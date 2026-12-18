package io.akeyo.genie.qa;

import java.util.*;

public final class TapSlotsTest {
    static int check(int[] before,int[] after){
        TapSlots plan=new TapSlots(before,after);
        boolean[] used=new boolean[before.length];
        int created=0;
        for(int j=0;j<after.length;j++){
            int from=plan.previous[j];
            if(from<0){
                for(int token:before)if(token==after[j])throw new AssertionError("Recreated existing button");
                created++;
            }else{
                if(used[from]||before[from]!=after[j])throw new AssertionError("Stale action");
                used[from]=true;
            }
        }
        if(!Arrays.equals(used,plan.retained))throw new AssertionError("Leaked button");
        return created;
    }
    public static void main(String[] args){
        int[] history=new int[200];Arrays.setAll(history,i->TapSlots.token(i+1,true));
        int[] appended=Arrays.copyOf(history,201);appended[200]=-201;
        if(check(history,appended)!=1||check(appended,history)!=0)throw new AssertionError();
        if(check(new int[]{1,2,-3},new int[]{-3,-2,1})!=1)throw new AssertionError();
        Random rng=new Random(95);
        for(int i=0;i<1000;i++){
            int[] before=rng.ints(1,70).distinct().limit(i%54).toArray();
            int[] after=rng.ints(1,70).distinct().limit(i%61).toArray();
            check(before,after);
        }
        System.out.println("200 retained and one new tap on append. 1000 reorder, insert and delete cases passed.");
    }
}
