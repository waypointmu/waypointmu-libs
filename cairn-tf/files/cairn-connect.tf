;;;; cairn-connect.tf: short names for /connect's relay options.
;;;;
;;;; A relay is another WaypointMU engine this client is attached to (a `wpmu --headless`, or any
;;;; wpmu with its squatter on). /connect -r opens a world on a relay, /connect -L on this computer
;;;; whatever new worlds open on by default; /help connect describes both.
;;;;
;;;;   /rconnect [relay] host port     the same as /connect -r [relay] host port
;;;;   /lconnect host port             the same as /connect -L host port
;;;;
;;;; Loaded by stdlib.wpmu.tf after tf-lib's stdlib.tf and before your startup files, so you can
;;;; redefine either there.

/loaded cairn-connect.tf

/def lconnect = /connect -L %*
/def rconnect = /connect -r %*

;;;; World names with spaces. A world saved as "Typhon Accords" is Typhon_Accords to TinyFugue, so
;;;; /connect and /world take the words as typed and look for that name. A host and a port are never
;;;; read as a name.

;;; /cairn_spaced [options] <words>: prints "[options] <name>" when the words together are a saved
;;; world, nothing otherwise.
/def -i cairn_spaced = \
    /let _opts=%; \
    /while ( {#} & {1} =/ "-*" ) \
        /let _opts=%{_opts} %{1}%; \
        /shift%; \
    /done%; \
    /while ( {#} > 1 & !({#} == 2 & regmatch("^[0-9]+$$", {2})) ) \
        /let _name=$[replace("'", "_", replace(" ", "_", {*}))]%; \
        /if ( world_info(_name, "name") !~ "" ) \
            /echo -- %{_opts} %{_name}%; \
            /return%; \
        /endif%; \
        /if ( _opts !/ "*-r" ) \
            /return%; \
        /endif%; \
        /let _opts=%{_opts} %{1}%; \
        /shift%; \
    /done

;;; TF warns when a macro takes a builtin's name. This one does so on purpose: gag that one warning.
/def -i -ag -h"CONFLICT connect" cairn_quiet_connect
/def -i connect = \
    /let _new=$(/cairn_spaced %*)%; \
    /if ( _new !~ "" ) \
        /@connect %{_new}%; \
    /else \
        /@connect %*%; \
    /endif
/undef cairn_quiet_connect

;;; tf-lib's /world, with the same look-up.
/def -i world = \
    /if (!getopts("nlqxfb", 0)) /return 0%; \
    /endif%; \
    /let _args=%*%; \
    /if (_args =~ "") \
        /let _args=$(/nth 1 $(/@listworlds -s))%; \
        /if (_args =/ "default") \
            /let _args=$(/nth 2 $(/@listworlds -s))%; \
        /endif%; \
    /endif%; \
    /let _new=$(/cairn_spaced %{_args})%; \
    /if (_new !~ "") \
        /let _args=%{_new}%; \
    /endif%; \
    /let _opts=%; \
    /if (is_open(_args)) \
        /if (opt_n) /let _opts=%_opts -n%; /endif%; \
        /if (opt_q) /let _opts=%_opts -q%; /endif%; \
        /@fg %_opts %_args%; \
    /else \
        /if (opt_l) /let _opts=%_opts -l%; /endif%; \
        /if (opt_q) /let _opts=%_opts -q%; /endif%; \
        /if (opt_x) /let _opts=%_opts -x%; /endif%; \
        /if (opt_f) /let _opts=%_opts -f%; /endif%; \
        /if (opt_b) /let _opts=%_opts -b%; /endif%; \
        /@connect %_opts %_args%; \
    /endif
