package io.akeyo.genie.qa;

import java.io.IOException;
import java.util.Arrays;
import okhttp3.*;
import org.json.JSONObject;

/** Intercept every request before networking. No real files, accounts or grants. */
public final class WorkspaceFilesTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static String mime;
    private static int status=200,count;
    private static byte[] body={65,66,67};
    private static Request last;
    private static final OkHttpClient client=new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .addInterceptor(chain->{
            last=chain.request();count++;
            check(last.method().equals("GET")&&last.url().isHttps()&&last.url().host().equals("www.googleapis.com"));
            check(last.header("Authorization").equals("Bearer synthetic")&&!last.url().toString().contains("synthetic"));
            return new Response.Builder().request(last).protocol(Protocol.HTTP_1_1).code(status).message("test")
                .body(ResponseBody.create(MediaType.parse(mime),body)).build();
        }).build();
    static JSONObject item(String type)throws Exception{
        return new JSONObject().put("id","Test-ID_1").put("mimeType",type).put("name","../report\u202e")
            .put("capabilities",new JSONObject().put("canDownload",true));
    }
    static WorkspaceFiles.Content read(JSONObject file,String format)throws Exception{
        return WorkspaceFiles.fetch(file,format,"synthetic",client);
    }
    static void refused(JSONObject file,String format,Class<?> reason)throws Exception{
        try{read(file,format);throw new AssertionError("Expected refusal");}
        catch(Exception error){if(!reason.isInstance(error))throw error;}
    }
    public static void main(String[] args)throws Exception{
        String google="application/vnd.google-apps.";
        JSONObject doc=item(google+"document"),png=item("image/png");
        for(String id:new String[]{"","../x","?q=evil","%2F","a/b","x\ny"})
            refused(item("text/plain").put("id",id),"preview",IllegalArgumentException.class);
        refused(item("text/html"),"preview",IllegalAccessException.class);
        refused(item("image/svg+xml"),"preview",IllegalAccessException.class);
        refused(item("application/pdf").put("capabilities",new JSONObject()),"PDF",IllegalAccessException.class);
        refused(item("text/plain").put("capabilities",new JSONObject().put("canDownload",false)),"preview",IllegalAccessException.class);
        refused(doc,"XLSX",IllegalAccessException.class);
        refused(item("image/png").put("size","10000001"),"PNG",WorkspaceFiles.TooLarge.class);
        check(count==0);
        for(String[] spec:new String[][]{{"document","DOCX","wordprocessingml.document"},
            {"spreadsheet","XLSX","spreadsheetml.sheet"},{"presentation","PPTX","presentationml.presentation"}}){
            JSONObject file=item(google+spec[0]);
            mime=spec[1].equals("XLSX")?"text/csv":"text/plain";
            check(read(file,"preview").text.equals("ABC"));
            check(last.url().encodedPath().equals("/drive/v3/files/Test-ID_1/export"));
            check(last.url().queryParameter("mimeType").equals(mime));
            mime="application/vnd.openxmlformats-officedocument."+spec[2];
            WorkspaceFiles.Content data=read(file,spec[1]);
            check(data.mime.equals(mime)&&last.url().queryParameter("mimeType").equals(mime));
            check(!data.name.contains("/")&&!data.name.contains("\u202e")&&data.name.endsWith(spec[1].toLowerCase(java.util.Locale.ROOT)));
            mime="application/pdf";
            check(read(file,"PDF").name.endsWith(".pdf"));
        }
        mime="image/png";
        WorkspaceFiles.Content data=read(png,"PNG");
        check(last.url().encodedPath().equals("/drive/v3/files/Test-ID_1")&&last.url().queryParameter("alt").equals("media"));
        check(Arrays.equals(data.bytes,body));
        data.clear();check(data.bytes[0]==0);
        mime="text/html";refused(doc,"preview",IOException.class);
        mime="text/plain";status=302;refused(doc,"preview",IOException.class);
        status=401;refused(doc,"preview",SecurityException.class);
        status=403;refused(doc,"preview",IllegalAccessException.class);
        status=200;body=new byte[512*1024+1];refused(doc,"preview",WorkspaceFiles.TooLarge.class);
        System.out.println("Drive selection, read permissions, export MIME, bounded previews and binary saves passed");
    }
}
