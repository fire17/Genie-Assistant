"""A single, account-free metadata operation. No generic extractor or media requests."""
import ipaddress
import json
import re
import sys
import urllib.parse

SITES = {
    'www.instagram.com': ('Instagram', ('instagram.com',)),
    'www.tiktok.com': ('TikTok', ('tiktok.com', 'tiktokv.com')),
    'www.youtube.com': ('youtube', ('youtube.com', 'youtubei.googleapis.com')),
}
OPTIONS = [
    '--ignore-config', '--no-plugin-dirs', '--no-playlist', '--no-update',
    '--no-js-runtimes', '--no-remote-components', '--no-cookies', '--no-cookies-from-browser',
    '--no-cache-dir', '--simulate', '--skip-download', '--no-check-formats',
    '--socket-timeout', '5', '--retries', '0', '--extractor-retries', '0',
    '--proxy', '', '--quiet', '--no-warnings', '--format', 'best[protocol=https][ext=mp4]',
    '--format-sort', 'vcodec:h264,acodec:aac',
]


def public(address):
    if '%' in address:
        return False
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    if not ip.is_global or ip.is_multicast or ip.is_reserved or ip.is_link_local:
        return False
    if ip.version == 4:
        return not address.startswith(('192.0.0.', '192.88.99.'))
    return (ip in ipaddress.ip_network('2000::/3') and not ip.sixtofour and not ip.teredo
            and ip not in ipaddress.ip_network('2001::/23')
            and ip not in ipaddress.ip_network('3fff::/20'))


def network_guard(sites):
    # Check each redirect and the actual address handed to connect(). A previous
    # public DNS answer never authorizes a subsequent connection to another IP.
    def allowed(host):
        return isinstance(host, str) and any(host == site or host.endswith('.' + site) for site in sites)

    def audit(event, args):
        if event == 'urllib.Request':
            parsed = urllib.parse.urlsplit(args[0])
            if (parsed.scheme != 'https' or parsed.username is not None or
                    parsed.port not in (None, 443) or not allowed(parsed.hostname)):
                raise PermissionError()
        elif event == 'socket.getaddrinfo':
            if args[1] != 443 or not allowed(args[0]):
                raise PermissionError()
        elif event == 'socket.connect':
            addr = args[1]
            if not sites or not isinstance(addr, tuple) or addr[1] != 443 or not public(addr[0]):
                raise PermissionError()
        elif event in ('socket.sendto', 'socket.sendmsg', 'socket.gethostbyname', 'socket.bind',
                       'subprocess.Popen', 'os.system', 'os.exec', 'os.posix_spawn', 'os.fork'):
            raise PermissionError()
    return audit


def main(url):
    extractor, domains = SITES[urllib.parse.urlsplit(url).hostname] if url else ('youtube', ())
    sys.addaudithook(network_guard(domains))
    import yt_dlp
    from yt_dlp.version import __version__
    args = yt_dlp.parse_options(OPTIONS + ['--use-extractors', extractor])
    if not url:
        print(__version__)
        return
    with yt_dlp.YoutubeDL(args.ydl_opts) as client:
        item = client.extract_info(url, download=False, process=False)
        if not item or item.get('_type', 'video') != 'video':
            raise ValueError()
        data = client.process_ie_result(item, download=False)
        fields = ('duration', 'protocol', 'ext', 'url', 'vcodec', 'acodec', 'availability',
                  'age_limit', 'is_live', 'live_status', 'has_drm', 'track', 'artist', 'categories')
        result = {key: data.get(key) for key in fields}
        headers = data.get('http_headers') or {}
        result['headers'] = {key: headers[key] for key in ('User-Agent',) if key in headers}
        print(json.dumps(result, ensure_ascii=True, allow_nan=False))
