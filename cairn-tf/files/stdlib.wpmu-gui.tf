;;;; stdlib.wpmu-gui.tf: the WaypointMU Client's entry point (the window, %wpmu_front gui).
;;;;
;;;; The Client loads this file first, before any other TF file. It loads the start-up both clients
;;;; share (stdlib.wpmu.tf) and starts the boot. %wpmu_cairn is the folder this file is in.
;;;;
;;;; The window binds no panel keys: it has its own menus and shortcuts, its own emoji picker and its
;;;; own panel focus, so TF bindings of ^O or ^X would only shadow them in the input bar. It does take
;;;; the keys that collide with editing shortcuts off tf-lib's bindings (cairn-kbstyle.tf: ^A is Select
;;;; All on a PC, /keyboard changes the style). Your own /bind and /def -b lines still work there.

/loaded stdlib.wpmu-gui.tf

/eval /load -q %{wpmu_cairn}/stdlib.wpmu.tf

;;; Step 4 for the window: the keyboard style, after tf-lib's own key bindings and before your startup files.
/def -i wpmu_front_boot = \
    /load -q %{wpmu_cairn}/cairn-kbstyle.tf%; \
    /kbstyle_apply

/wpmu_boot_start
