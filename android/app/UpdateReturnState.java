package io.akeyo.genie.qa;

/** Eligibility for one submitted install. Focus changes never extend its lifetime. */
enum UpdateReturnState {
    NONE, BACKGROUND, FOREGROUND, REVIEW, HIDDEN_REVIEW;

    static UpdateReturnState pending(boolean manual,boolean foreground){
        if(manual)return foreground?REVIEW:HIDDEN_REVIEW;
        return foreground?FOREGROUND:BACKGROUND;
    }
    boolean launch(){return this==FOREGROUND||this==REVIEW;}
    boolean notifyUser(){return launch()||this==HIDDEN_REVIEW;}
    UpdateReturnState focus(boolean focused){
        // Opening the system installer itself takes focus away from Chat.
        if(this==FOREGROUND||this==BACKGROUND)return pending(false,focused);
        return this;
    }
    UpdateReturnState resume(boolean focused){
        // A return from explicit review without replacement includes cancellation.
        if(this==REVIEW||this==HIDDEN_REVIEW)return NONE;
        return focus(focused);
    }
    UpdateReturnState stop(){
        // A full-screen installer and leaving it for Home can look identical.
        return this==REVIEW?HIDDEN_REVIEW:focus(false);
    }
}
