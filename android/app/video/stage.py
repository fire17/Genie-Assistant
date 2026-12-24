"""Package the pinned Chaquopy CPython targets without a device-side installer."""
from pathlib import Path
from sys import argv
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

HERE = Path(__file__).resolve().parent
ABIS = ('arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64')
PREFIX = 'assets/genie_video/'
# Interpreter startup and the extension finder must run before zlib is loaded.
BOOT = {'encodings/__init__.py', 'encodings/aliases.py', 'encodings/utf_8.py',
        'encodings/ascii.py', 'codecs.py', 'io.py', 'abc.py'}
SKIP = {'_ctypes', '_sqlite3', '_xxtestfuzz', '_xxsubinterpreters', 'xxlimited',
        'xxlimited_35', 'ossaudiodev', 'audioop', '_lsprof', 'syslog'}
LIBS = ('libpython3.11.so', 'libssl_python.so', 'libcrypto_python.so')


def native(dest):
    for abi in ABIS:
        directory = dest / abi
        directory.mkdir(parents=True, exist_ok=True)
        with ZipFile(f'build/native/py-{abi}.zip') as target:
            for name in LIBS:
                (directory / name).write_bytes(target.read(f'jniLibs/{abi}/{name}'))
            for entry in target.namelist():
                if not entry.startswith(f'lib-dynload/{abi}/') or not entry.endswith('.cpython-311.so'):
                    continue
                name = Path(entry).name.split('.')[0]
                if name not in SKIP and name.isascii() and name.isidentifier():
                    (directory / f'libgeniepy_{name}.so').write_bytes(target.read(entry))
            for required in ('_ssl', '_socket', 'zlib', '_struct', 'binascii', 'pyexpat'):
                if not (directory / f'libgeniepy_{required}.so').is_file():
                    raise ValueError(f'Missing {required} for {abi}')


def assets(path):
    # zipimport reads the installed APK directly. One stdlib for all ABIs.
    with ZipFile('build/native/py-stdlib.zip') as std, ZipFile(path, 'a') as apk:
        for entry in sorted(std.namelist()):
            if not entry.endswith('.py') or entry.split('/')[0] in (
                    'distutils', 'lib2to3', 'unittest', 'idlelib', 'sqlite3', 'ctypes'):
                continue
            apk.writestr(PREFIX + entry, std.read(entry), ZIP_STORED if entry in BOOT else ZIP_DEFLATED)
        apk.write(HERE / 'bootstrap.py', PREFIX + 'bootstrap.py', ZIP_STORED)
        apk.write(HERE / 'metadata.py', PREFIX + 'metadata.py', ZIP_DEFLATED)
        apk.write(HERE / 'LICENSE.txt', PREFIX + 'LICENSE.txt', ZIP_DEFLATED)


if __name__ == '__main__':
    {'native': native, 'assets': assets}[argv[1]](Path(argv[2]))
