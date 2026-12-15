"""Refresh catalogue.json from a public ETH Polybox folder. Python 3.11+."""
import base64
import json
import re
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
HOST = 'https://polybox.ethz.ch'
DAV = '/public.php/webdav/'
AUDIO = set('mp3 wav m4a aac flac ogg oga opus aiff aif wma mka alac caf'.split())
VIDEO = set('mp4 mov m4v webm mkv avi mpeg mpg ogv flv mts m2ts ts wmv 3gp'.split())


def discover(token, folder=''):
    auth = base64.b64encode((token + ':').encode()).decode()
    request = Request(HOST + DAV + quote(folder), method='PROPFIND',
                      headers={'Depth': '1', 'Authorization': 'Basic ' + auth})
    with urlopen(request, timeout=45) as response:
        if response.status != 207:
            raise ValueError('Expected WebDAV multistatus')
        listing = ET.parse(response)
    found_self = False
    for item in listing.findall('{DAV:}response'):
        href = unquote(urlsplit(item.findtext('{DAV:}href')).path)
        if not href.startswith(DAV + folder):
            raise ValueError('Unexpected WebDAV path')
        path = href[len(DAV):]
        if path.rstrip('/') == folder.rstrip('/'):
            found_self = True
            continue
        if '/' in path[len(folder):].rstrip('/') or PurePosixPath(path).name in ('', '..'):
            raise ValueError('Expected direct child')
        if ' 200 ' not in item.findtext('{DAV:}propstat/{DAV:}status', ''):
            raise ValueError('Incomplete listing for ' + path)
        if item.find('.//{DAV:}collection') is not None:
            yield from discover(token, path.rstrip('/') + '/')
            continue
        ext = PurePosixPath(path).suffix[1:].lower()
        mime = item.findtext('.//{DAV:}getcontenttype', '').split('/')[0]
        kind = 'video' if ext in VIDEO else 'audio' if ext in AUDIO else mime
        if folder.count('/') == 1 and path == folder + 'info.txt':
            kind = 'info'
        elif kind not in ('video', 'audio'):
            continue
        yield dict(path=path, kind=kind, title=PurePosixPath(path).stem.replace('_', ' '),
                   url=f'{HOST}/public.php/dav/files/{token}/{quote(path)}',
                   size=int(item.findtext('.//{DAV:}getcontentlength')),
                   etag=item.findtext('.//{DAV:}getetag', '').strip('"'))
    if not found_self:
        raise ValueError('Incomplete listing for /' + folder)


def sample(file, start, length):
    size = file['size']
    end = min(size, start + length) - 1
    if start < 0 or end < start or end - start + 1 >= size:
        return b''
    request = Request(file['url'], headers={'Range': f'bytes={start}-{end}'})
    with urlopen(request, timeout=35) as response:
        if response.status != 206 or response.headers.get('Content-Range') != f'bytes {start}-{end}/{size}':
            raise ValueError('Range unavailable')
        return response.read(end - start + 1)


def number(data):
    return int.from_bytes(data, 'big')


def chapters(data):
    # Nero chpl v1 stores 100 ns timestamps and length-prefixed UTF-8 titles.
    pos = data.rfind(b'chpl\x01\0\0\0')
    if pos < 4:
        return []
    end = pos - 4 + number(data[pos-4:pos])
    if end > len(data) or end <= pos + 12:
        return []
    result = []
    cursor = pos + 13
    for _ in range(data[pos + 12]):
        if cursor + 9 > end:
            return []
        start = number(data[cursor:cursor+8]) / 10_000_000
        length = data[cursor+8]
        cursor += 9
        if cursor + length > end or (result and start <= result[-1]['start']):
            return []
        title = data[cursor:cursor+length].decode('utf8', 'replace')
        result.append(dict(start=round(start, 3), title=title))
        cursor += length
    return result


def metadata(file):
    if file['kind'] == 'info':
        with urlopen(file['url'], timeout=35) as response:
            text = response.read(16385)
        if len(text) > 16384:
            raise ValueError('info.txt exceeds 16 KiB')
        details = {}
        for line in text.decode('utf-8-sig').splitlines():
            key, _, value = line.partition(':')
            key = key.strip().lower()
            if key in ('title', 'date', 'venue') and value.strip():
                details[key] = value.strip()
        return dict(details=details)
    ext = PurePosixPath(file['path']).suffix.lower()
    if file['size'] < 262144:
        return {}
    if ext == '.mp3':
        head = sample(file, 0, 4096)
        # MPEG-1 Layer III Xing/Info frame count, without scanning the stream.
        match = re.search(b'\xff[\xfa\xfb](.).{18,35}?(?:Info|Xing)', head, re.S)
        if match and number(head[match.end():match.end()+4]) & 1:
            rate = (44100, 48000, 32000, 0)[(match[1][0] >> 2) & 3]
            frames = number(head[match.end()+4:match.end()+8])
            if rate and frames:
                return dict(duration=round(frames * 1152 / rate, 3))
    if ext not in ('.mov', '.mp4', '.m4v'):
        return {}
    # Walk top-level box sizes to skip mdat. Inspect only the ends of moov.
    offset = 0
    for _ in range(16):
        header = sample(file, offset, 128)
        size = number(header[:4])
        if size == 1:
            size = number(header[8:16])
        if size < 8 or offset + size > file['size']:
            return {}
        if header[4:8] == b'moov':
            length = min(size, 65536)
            tail = sample(file, offset + size - length, length)
            marks = chapters(tail)
            if not marks and size > length:
                marks = chapters(sample(file, offset, length))
            result = dict(chapters=marks)
            pos = header.find(b'mvhd')
            if 0 <= pos <= 88:
                wide = header[pos+4] == 1
                scale = pos + (24 if wide else 16)
                rate = number(header[scale:scale+4])
                ticks = number(header[scale+4:scale+(12 if wide else 8)])
                if rate and ticks:
                    result['duration'] = round(ticks / rate, 3)
            return result
        offset += size
    return {}


def main():
    token = json.loads((ROOT / 'config.json').read_text('utf8'))['share']
    if not re.fullmatch('[a-zA-Z0-9_-]+', token):
        raise ValueError('Invalid share token')
    target = ROOT / 'catalogue.json'
    previous = json.loads(target.read_text('utf8')) if target.exists() else []
    cache = {(f['url'], f['etag']): f for f in previous if f['etag'] and not f.get('retry')}

    def enrich(file):
        old = cache.get((file['url'], file['etag']))
        if old and old['size'] == file['size']:
            return old
        try:
            file.update(metadata(file))
        except OSError as error:
            print(file['path'], error)
            file['retry'] = True
        except ValueError as error:
            print(file['path'], error)
        return file

    files = sorted(discover(token), key=lambda f: f['path'])
    with ThreadPoolExecutor(4) as pool:
        records = list(pool.map(enrich, files))
    temp = target.with_suffix('.tmp')
    temp.write_text(json.dumps(records, ensure_ascii=False, indent=2) + '\n', 'utf8', newline='\n')
    temp.replace(target)
    print(f'{len(records)} catalogue entries, {sum(len(f.get("chapters", [])) for f in records)} chapters')


if __name__ == '__main__':
    main()
