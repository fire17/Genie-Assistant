"""Read Android's H.264 stream in memory. Keep only the latest decoded frame."""
import asyncio, os, contextlib, time
from PIL import Image

WIDTH,HEIGHT=432,936

class ScreenStream:
    def __init__(self):
        self.signal=asyncio.Event()
        self.latest=None
        self.task=None
        self.started=time.monotonic()

    async def pump(self):
        from imageio_ffmpeg import get_ffmpeg_exe
        sdk=os.path.join(os.environ['ANDROID_HOME'],'platform-tools','adb')
        read_fd,write_fd=os.pipe()
        encoder=decoder=None
        try:
            try:
                encoder=await asyncio.create_subprocess_exec(
                    sdk,'exec-out','screenrecord','--output-format=h264','--size','432x936',
                    '--bit-rate','850000','--time-limit','175','-',
                    stdin=asyncio.subprocess.DEVNULL,stdout=write_fd,stderr=asyncio.subprocess.DEVNULL)
                decoder=await asyncio.create_subprocess_exec(
                    get_ffmpeg_exe(),'-nostdin','-loglevel','error','-threads','1',
                    '-probesize','32','-analyzeduration','0','-flags','low_delay',
                    '-f','h264','-i','pipe:0','-threads','1','-fps_mode','passthrough',
                    '-f','rawvideo','-pix_fmt','rgb24','pipe:1',
                    stdin=read_fd,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
            finally:
                os.close(read_fd);os.close(write_fd)
            while True:
                self.latest=await decoder.stdout.readexactly(WIDTH*HEIGHT*3)
                self.signal.set()
        finally:
            for proc in (encoder,decoder):
                if proc and proc.returncode is None:
                    with contextlib.suppress(ProcessLookupError):proc.kill()
            for proc in (encoder,decoder):
                if proc:
                    with contextlib.suppress(Exception):await asyncio.wait_for(proc.communicate(),1)
            self.signal.set()

    async def read(self):
        if not self.task:self.task=asyncio.create_task(self.pump())
        await asyncio.wait_for(self.signal.wait(),3)
        self.signal.clear()
        if self.task.done():raise OSError('screenrecord')
        return Image.frombytes('RGB',(WIDTH,HEIGHT),self.latest)

    async def close(self):
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task,return_exceptions=True)
