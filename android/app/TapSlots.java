package io.akeyo.genie.qa;

import java.util.Arrays;
import java.util.HashMap;

/** Match controls for a single layer update. No references to views, contacts or text. */
final class TapSlots {
    final int[] previous;
    final boolean[] retained;
    // A changed long-press contract needs a fresh listener even for the same node.
    static int token(int id,boolean hold){return hold?-id:id;}
    TapSlots(int[] before,int[] after){
        previous=new int[after.length];
        retained=new boolean[before.length];
        Arrays.fill(previous,-1);
        // Most commits just append a row or replace one in place.
        int a=0,b=before.length-1,c=after.length-1;
        while(a<=b&&a<=c&&before[a]==after[a]){
            retained[a]=true;previous[a]=a;a++;
        }
        while(b>=a&&c>=a&&before[b]==after[c]){
            retained[b]=true;previous[c]=b;b--;c--;
        }
        if(a>b||a>c)return;
        HashMap<Integer,Integer> middle=new HashMap<>();
        for(int i=a;i<=b;i++)middle.put(before[i],i);
        for(int i=a;i<=c;i++){
            Integer old=middle.remove(after[i]);
            if(old!=null){previous[i]=old;retained[old]=true;}
        }
    }
}
