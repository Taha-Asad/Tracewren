-- FR-3.8b: a re-wrap must re-encrypt every ciphertext of a report, including the Class C transition
-- justifications, or a removed defender's key could still open them. The runtime role may replace only
-- the ciphertext column; who did what, when, and in which state stays immutable, and rows cannot be deleted.
GRANT UPDATE (justification_ciphertext) ON bbt_core.report_transition_justifications TO bbt_app_runtime;
