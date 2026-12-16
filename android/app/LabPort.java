package io.akeyo.genie.qa;

import android.net.*;
import android.util.Base64;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import java.util.function.BiConsumer;

// Local abstract socket on the emulator only. Never listen on a network port.
final class LabPort extends Thread {
    private final BiConsumer<String,String> notify;
    private volatile LocalServerSocket listener;
    private volatile LocalSocket client;
    private volatile boolean done;
    private final BlockingQueue<byte[]> pending=new ArrayBlockingQueue<>(64);

    LabPort(BiConsumer<String,String> notify){super("GenieQA");this.notify=notify;}
    void offer(String type,String data){
        if(client==null || type.length()!=1 || !"BEUST".contains(type) || data.length()>262144)return;
        byte[] raw=type.equals("T")?data.getBytes(StandardCharsets.UTF_8):Base64.decode(data,Base64.NO_WRAP);
        byte[] packet=new byte[raw.length+1];packet[0]=(byte)type.charAt(0);
        System.arraycopy(raw,0,packet,1,raw.length);
        if(!pending.offer(packet))disconnect();
    }
    private void disconnect(){try{if(client!=null)client.close();}catch(IOException ignored){}}
    void shutdown(){done=true;disconnect();try{if(listener!=null)listener.close();}catch(IOException ignored){}}
    @Override public void run(){
        try{
            listener=new LocalServerSocket("genie.qa.v1");
            android.util.Log.i("Genie","Emulator port ready");
            while(!done){
                try(LocalSocket socket=listener.accept()){
                    int uid=socket.getPeerCredentials().getUid();
                    if(uid!=2000 && uid!=0){android.util.Log.w("Genie","Refused local client");continue;}
                    DataInputStream in=new DataInputStream(socket.getInputStream());
                    DataOutputStream out=new DataOutputStream(socket.getOutputStream());
                    pending.clear();client=socket;
                    Thread writer=new Thread(()->{
                        try{
                            while(client==socket){
                                byte[] packet=pending.take();
                                out.writeInt(packet.length);out.write(packet);out.flush();
                            }
                        }catch(InterruptedException ignored){}catch(IOException e){if(client==socket)disconnect();}
                    },"GenieQAWrite");
                    writer.start();
                    try{
                        while(!done){
                            int size=in.readInt();if(size<1||size>196608)break;
                            String type=Character.toString((char)in.readUnsignedByte());
                            if(!"MAJPLDQ".contains(type))break;
                            byte[] raw=new byte[size-1];in.readFully(raw);
                            notify.accept(type,type.equals("J")?new String(raw,StandardCharsets.UTF_8):Base64.encodeToString(raw,Base64.NO_WRAP));
                        }
                    }finally{client=null;writer.interrupt();notify.accept("D","");}
                }catch(IOException e){if(done)break;}
            }
        }catch(IOException e){android.util.Log.w("Genie","QA port unavailable");}
    }
}
