package io.akeyo.genie.qa;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import org.json.*;

final class MacResetTest {
    interface Job {void run()throws Exception;}
    static void rejected(Job job)throws Exception{
        try{job.run();throw new AssertionError("Unexpected success");}catch(IOException expected){}
    }
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static byte[] bytes(String value){return value.getBytes(StandardCharsets.US_ASCII);}
    static final String own=DeviceRoster.id(),nonce=DeviceRoster.id();
    static MacWire wire(int code)throws Exception{
        MacWire w=new MacWire("genie-mac://connect/v2/"+own+own,MacWire.newKey());
        w.use(new MacWire.Channel(){
            public byte[] exchange(String header,byte[] data)throws IOException{
                check(header.equals("reset-ack")&&nonce.equals(new String(data,StandardCharsets.US_ASCII)));
                if(code==0)throw new IOException();
                return bytes(code+"\n");
            }
            public void stop(){}
        });
        return w;
    }
    static String request(JSONObject response,boolean advertised)throws Exception{
        return MacReset.requested(response,DeviceRoster.validate(response,own,110),advertised);
    }
    public static void main(String[] args)throws Exception{
        JSONArray rows=new JSONArray();
        rows.put(DeviceRoster.report(DeviceRoster.id(),"Mac",new JSONArray()).put("kind","mac").put("lastSeen",100));
        JSONObject self=DeviceRoster.report(own,"Phone",new JSONArray()).put("lastSeen",100);
        rows.put(self);
        JSONObject result=new JSONObject().put("devices",rows).put("resetLink",nonce);
        check(request(result,true)==null);
        self.put("primary","true");
        check(request(result,true)==null);
        self.put("primary",true);
        check(request(result,false)==null);
        check(nonce.equals(request(result,true)));
        check(!DeviceRoster.validate(result,own,110).toString().contains(nonce));
        for(Object bad:new Object[]{"",nonce+"/",nonce+"\n",nonce.substring(1),JSONObject.NULL,1})
            rejected(()->request(result.put("resetLink",bad),true));
        result.put("resetLink",nonce);
        rows.put(self);
        rejected(()->request(result,true));

        File dir=new File(args[0]);
        File link=new File(dir,"mac-link-v1");
        File sibling=new File(dir,"directory-"+DeviceRoster.id());
        Files.write(sibling.toPath(),bytes("another device"));
        rejected(()->MacReset.park(link,own,nonce));
        check(MacReset.pending(sibling)==null);
        for(int terminal:new int[]{204,403,412}){
            Files.write(link.toPath(),bytes("original sealed pair"));
            rejected(()->MacReset.park(link,own,".."));
            MacReset r=MacReset.park(link,own,nonce);
            check(!link.exists()&&r.parked.isFile());
            // Simulate process death before the receipt, replacement approval and lost response.
            Files.write(link.toPath(),bytes("new sealed pair"));
            rejected(()->MacReset.park(link,own,nonce));
            MacReset recovered=MacReset.pending(r.parked);
            check(recovered!=null&&recovered.directoryId.equals(own));
            MacWire failed=wire(0);
            rejected(()->recovered.complete(failed));
            failed.retire();
            rejected(()->failed.send("unlink",new byte[0],null));
            rejected(()->failed.send("reset-ack",bytes(nonce),own));
            rejected(()->failed.send("reset-ack",bytes(nonce+"x"),null));
            rejected(()->recovered.complete(failed));
            MacWire retry=wire(503);retry.retire();
            check(!recovered.complete(retry)&&r.parked.isFile());
            MacWire resolved=wire(terminal);resolved.retire();
            check(recovered.complete(resolved)&&!r.parked.exists());
            check(recovered.complete(failed));
            check(java.util.Arrays.equals(Files.readAllBytes(link.toPath()),bytes("new sealed pair")));
            check(java.util.Arrays.equals(Files.readAllBytes(sibling.toPath()),bytes("another device")));
        }
        System.out.println("Primary-only reset, stale receipts, retry and replacement pair isolation passed");
    }
}
