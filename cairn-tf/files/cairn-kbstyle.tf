;;;; cairn-kbstyle.tf: the WaypointMU Client's keyboard style.
;;;;
;;;; Loaded by stdlib.wpmu-gui.tf (the window only; wpmu, the terminal, keeps TinyFugue's keys as they are)
;;;; after tf-lib's kbbind.tf and before your startup files, so your own /bind lines win.
;;;;
;;;; tf-lib binds the emacs keys ^A ^E ^K ^U ^W ... for a terminal. In a window ^A is Select All and ^F is
;;;; Find, so on a PC keyboard (Windows, Linux) this file takes those few collisions off TinyFugue's keys and the
;;;; input line does what every other program does:
;;;;
;;;;   style    where                       ^A              ^F        ^Y      the other ^ keys
;;;;   pc       Windows, Linux (auto)       select all      find      redo    TinyFugue's (^E end, ^K, ^U, ^W ...)
;;;;   mac      macOS (auto)                start of line   cursor    yank    TinyFugue's; Cmd+A selects all
;;;;   tf       classic TinyFugue           start of line   cursor    yank    TinyFugue's
;;;;   (web)    the browser, wpmu_os js     none of the emacs ^ letters is bound: the browser's own shortcuts work
;;;;
;;;; Home, End and the arrows work in every style. The Client's input line follows the same style
;;;; (Preferences > Keyboard); this file is only the TinyFugue half.
;;;;
;;;; Change it:   /keyboard pc     /keyboard mac     /keyboard tf     /keyboard auto     /keyboard (shows it)
;;;; Rebind one:  /bind ^A = /dokey home    (in your startup file; it loads after this one, so it wins)
;;;; %wpmu_os names the operating system (windows, darwin, linux, or js for the browser).

;;; What each style takes off TinyFugue's keys.
/set kbstyle_pc=^A ^F ^Y
/set kbstyle_web=^A ^B ^D ^E ^F ^K ^N ^P ^T ^U ^W ^Y

;;; /kbstyle_unbind <keys>: take keys off TinyFugue's bindings (only called once tf-lib has bound them).
/def -i kbstyle_unbind = \
    /while ( {#} ) \
        /unbind %{1}%; \
        /shift%; \
    /done

/def -i kbstyle_apply = \
    /let _s=%{keyboard_style}%; \
    /let _tf=$[lib_dir("tf-lib")]%; \
    /if ( _s !~ "pc" & _s !~ "mac" & _s !~ "tf" ) \
        /if ( wpmu_os =~ "js" ) /let _s=web%; \
        /elseif ( wpmu_os =~ "darwin" ) /let _s=mac%; \
        /else /let _s=pc%; \
        /endif%; \
    /endif%; \
    /if ( keyboard_profile =~ "pc" | keyboard_profile =~ "web" ) \
        /if ( _s !~ keyboard_profile & _tf !~ "" ) \
            /load -q %{_tf}/kbbind.tf%; \
        /endif%; \
    /endif%; \
    /if ( _tf !~ "" ) \
        /if ( _s =~ "pc" ) /kbstyle_unbind %{kbstyle_pc}%; /endif%; \
        /if ( _s =~ "web" ) /kbstyle_unbind %{kbstyle_web}%; /endif%; \
    /endif%; \
    /set keyboard_profile=%{_s}

/def -i keyboard = \
    /if ( {#} =~ 0 ) \
        /echo %% Keyboard style: %{keyboard_profile}. Change it with /keyboard auto|pc|mac|tf.%; \
    /elseif ( {1} =~ "auto" | {1} =~ "pc" | {1} =~ "mac" | {1} =~ "tf" ) \
        /set keyboard_style=%{1}%; \
        /kbstyle_apply%; \
        /echo %% Keyboard style: %{keyboard_profile}.%; \
    /else \
        /echo %% /keyboard: auto, pc, mac or tf.%; \
    /endif
