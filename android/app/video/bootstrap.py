"""Run from the installed APK with the verified zipapp as the only extra import root."""
import sys
import _frozen_importlib_external as machinery
import posix

native, cli = sys.argv[1:]
sys.path[:] = [sys.path[0], cli]


class InstalledExtensions:
    @staticmethod
    def find_spec(name, path=None, target=None):
        if not name.isascii() or not name.isidentifier():
            return None
        library = native + '/libgeniepy_' + name + '.so'
        try:
            posix.stat(library)
        except OSError:
            return None
        return machinery.spec_from_file_location(name, library)


sys.meta_path.insert(0, InstalledExtensions)
import metadata

metadata.main(sys.stdin.buffer.readline(768).decode('ascii').rstrip('\n'))
