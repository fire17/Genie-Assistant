package io.akeyo.genie.qa;

import java.io.*;
import java.nio.ByteBuffer;
import java.security.*;
import java.util.*;

/** Version-scoped restrictions on the existing signed channel. No URLs or installation commands. */
final class ReleaseControl {
    static final int MAX_WIRE=8192;
    static final long LIFETIME=90L*86400;
    static final int FREEZE=1, CANCEL=2, ROLL=3, RECOVER=4;
    private static final long MAGIC=0x47454e4945524301L; // GENIERC + binary format 1
    enum Decision { OFFER, HIDDEN, STAGE, FROZEN, CANCELLED }
    final long issued;
    private final SortedMap<Integer,Rule> rules;

    static final class Rule {
        final int mode,base,experiment,start,end;
        final long reveal;
        final boolean preload;
        Rule(int mode,int base){this(mode,base,0,0,0,0,false);}
        Rule(int mode,int base,int experiment,int start,int end,long reveal,boolean preload){
            this.mode=mode;this.base=base;this.experiment=experiment;
            this.start=start;this.end=end;this.reveal=reveal;this.preload=preload;
        }
        boolean cancelled(){return mode==CANCEL||mode==RECOVER;}
        void validate(int version,long issued)throws IOException{
            if(version<=0||mode<FREEZE||mode>RECOVER)throw new IOException("Invalid revision");
            if(mode==RECOVER?(base<=0||base>=version):base!=0)throw new IOException("Invalid recovery base");
            if(mode==ROLL){
                if(experiment<=0||start<0||start>=end||end>10000||reveal<0||reveal>=issued+LIFETIME)
                    throw new IOException("Invalid rollout");
            }else if(experiment!=0||start!=0||end!=0||reveal!=0||preload)
                throw new IOException("Unexpected rollout parameters");
        }
    }
    ReleaseControl(long issued,Map<Integer,Rule> rules)throws IOException{
        if(issued<1||issued>9999999999L||rules.size()>256)throw new IOException("Invalid policy");
        this.issued=issued;
        this.rules=Collections.unmodifiableSortedMap(new TreeMap<>(rules));
        for(Map.Entry<Integer,Rule> entry:this.rules.entrySet())entry.getValue().validate(entry.getKey(),issued);
    }

    // Kept in one implementation so the offline signer and phone agree byte-for-byte.
    byte[] body()throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        DataOutputStream data=new DataOutputStream(out);
        data.writeLong(MAGIC);
        data.writeLong(issued);
        data.writeShort(rules.size());
        for(Map.Entry<Integer,Rule> entry:rules.entrySet()){
            Rule r=entry.getValue();
            data.writeInt(entry.getKey());
            data.writeByte(r.mode);
            if(r.mode==RECOVER)data.writeInt(r.base);
            if(r.mode==ROLL){
                data.writeInt(r.experiment);data.writeShort(r.start);data.writeShort(r.end);
                data.writeLong(r.reveal);data.writeBoolean(r.preload);
            }
        }
        return out.toByteArray();
    }
    static ReleaseControl verify(byte[] bytes,PublicKey key)throws GeneralSecurityException,IOException{
        if(bytes.length>MAX_WIRE)throw new IOException("Oversized policy");
        DataInputStream in=new DataInputStream(new ByteArrayInputStream(bytes));
        int n=in.readUnsignedShort();
        if(n<128||n>1024||n+2>=bytes.length)throw new IOException("Invalid policy signature length");
        byte[] sig=new byte[n];
        in.readFully(sig);
        Signature check=Signature.getInstance("SHA256withRSA");
        check.initVerify(key);
        check.update(bytes,n+2,bytes.length-n-2);
        if(!check.verify(sig))throw new SignatureException();
        if(in.readLong()!=MAGIC)throw new IOException("Unrecognized policy");
        long issued=in.readLong();
        int count=in.readUnsignedShort(),previous=0;
        if(count>256)throw new IOException("Too many rules");
        TreeMap<Integer,Rule> rules=new TreeMap<>();
        for(int i=0;i<count;i++){
            int version=in.readInt(),mode=in.readUnsignedByte();
            if(version<=previous)throw new IOException("Unordered policy");
            previous=version;
            Rule rule;
            if(mode==ROLL){
                int experiment=in.readInt(),start=in.readUnsignedShort(),end=in.readUnsignedShort();
                long reveal=in.readLong();
                int preload=in.readUnsignedByte();
                if(preload>1)throw new IOException("Invalid stage flag");
                rule=new Rule(mode,0,experiment,start,end,reveal,preload==1);
            }else rule=new Rule(mode,mode==RECOVER?in.readInt():0);
            rules.put(version,rule);
        }
        if(in.read()!=-1)throw new IOException("Trailing policy bytes");
        return new ReleaseControl(issued,rules);
    }
    boolean fresh(long now){return issued<=now&&now-issued<LIFETIME;}
    // A full signed snapshot must preserve every tombstone, even across missed revisions.
    void follows(ReleaseControl old)throws IOException{
        if(old==null)return;
        if(issued<old.issued||issued==old.issued&&!Arrays.equals(body(),old.body()))
            throw new IOException("Stale or conflicting policy");
        for(Map.Entry<Integer,Rule> e:old.rules.entrySet()){
            Rule oldRule=e.getValue(),next=rules.get(e.getKey());
            if(oldRule.cancelled()&&(next==null||!next.cancelled()||oldRule.base!=0&&oldRule.base!=next.base))
                throw new IOException("Cannot reinstate a withdrawn version");
        }
    }
    // Same experiment ID and installation seed give stable buckets across releases.
    static int bucket(byte[] seed,int experiment){
        if(seed==null||seed.length!=16||experiment<=0)throw new IllegalArgumentException("Invalid cohort");
        try{
            byte[] bytes=ByteBuffer.allocate(20).putInt(experiment).put(seed).array();
            int value=ByteBuffer.wrap(MessageDigest.getInstance("SHA-256").digest(bytes)).getInt();
            return (int)((value&0xffffffffL)*10000L>>>32);
        }catch(NoSuchAlgorithmException impossible){throw new AssertionError(impossible);}
    }
    Decision decision(int version,byte[] seed,long now,boolean enabled,boolean canPreload){
        if(!enabled||version<=0||!fresh(now))return Decision.HIDDEN;
        Rule r=rules.get(version);
        if(r==null)return Decision.OFFER;
        if(r.cancelled())return Decision.CANCELLED;
        if(r.mode==FREEZE)return Decision.FROZEN;
        if(seed==null||seed.length!=16)return Decision.HIDDEN;
        int cohort=bucket(seed,r.experiment);
        if(cohort<r.start||cohort>=r.end)return Decision.HIDDEN;
        if(now<r.reveal)return r.preload&&canPreload?Decision.STAGE:Decision.HIDDEN;
        return Decision.OFFER;
    }
    boolean restoreBundled(int installed,int livePage,long now,boolean enabled){
        Rule rule=rules.get(livePage);
        return enabled&&fresh(now)&&rule!=null&&rule.mode==RECOVER&&rule.base==installed&&!rules.containsKey(installed);
    }
    TreeMap<Integer,Rule> snapshot(){return new TreeMap<>(rules);}
}
