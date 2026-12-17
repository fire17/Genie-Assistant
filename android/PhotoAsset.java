import java.io.File;
import javax.imageio.ImageIO;

/** Package a color-managed sRGB rendition for Android WebView, which can
 * ignore the ProPhoto ICC profile. The shared photo and the native decoder
 * keep their original input. No app-side conversion or extra dependency. */
class PhotoAsset {
    public static void main(String[] args) throws Exception {
        var image=ImageIO.read(new File(args[0]));
        if(image==null||!image.getColorModel().getColorSpace().isCS_sRGB())
            throw new IllegalStateException("Expected an sRGB decode");
        if(!ImageIO.write(image,"png",new File(args[1])))
            throw new IllegalStateException("Missing PNG encoder");
    }
}
