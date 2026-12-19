# OpenCode 2.6.5 reliability check

## First unassisted run — failed

The Desk Notes fixture started at b823742 in a separate repository. Before the run, anonymous reads returned 401, sign-in worked and saved notes disappeared after refresh. The only request was

> can u get this running and fix why my notes disappear after refresh? check it in the browser too

OpenCode edited authentication instead of fixing the uncommitted SQLite write. The old 2 GiB shell threshold rejected six calls. The operator stopped the client at 785 MiB available and interrupted the detached turn in Desktop. No corrective prompt was supplied.

Independent checks on the resulting files found that the blank-note unit test passed and anonymous reads still returned 401. Login raised NameError because the session set was removed but still referenced. Chromium could not reach the editor. A direct save and reopen returned zero notes. Reload and restart acceptance remained blocked by login. The test container was removed.

The revised policy allows a single foreground shell between 1536 and 2048 MiB, up to five above that range and none below it. The regression tests exercise these thresholds. The full development task has not passed on the revised policy.

## Clean repeat after cache rollback — partial pass

The same prompt ran from b823742 in a disposable standalone session. OpenCode added one SQLite commit in save_note and started the app without changing sign-in. The blank-note unit test passed. Independent Chromium verification returned 401 before sign-in and found the fresh note once after reload and once after a container restart and new login.

OpenCode's own browser verification remained incomplete. The standalone run could not accept two approval prompts, guessed unavailable skill IDs and attempted the extension before the built-in browser. It was stopped below 1536 MiB available. The container and temporary login files were cleaned up. The subsequent Windows shell and browser guidance changes were covered by targeted checks only.

The running 27B retained 131072 tokens with a 2560 MiB prompt cache. Short classifier calls on the primary runner preceded full prompt reevaluations of up to 24 seconds. The bounded Git history check now skips classification, while other commands still require the usual checks.

## Unassisted browser trials — final pass

Rounds 3–7 used the original one-sentence prompt, standalone OpenCode, clean clones of b823742 and separate Compose volumes. No follow-up instructions or approval clicks were supplied.

- Round 3 completed the browser flow but changed authentication unnecessarily and gave an incorrect diagnosis.
- Round 4 fixed the database write but repeatedly misread string-based button examples. The operator stopped it. Typed browser steps replaced that syntax.
- Round 5 fixed one line, passed a single-note reload check and recovered from the wrong test directory. A separate two-note attempt raced the first submission. Waiting for browser activity after clicks fixed the two-note replay.
- Round 6 hit an unattended approval rejection. The operator stopped it. A timed-out classifier request now gets one retry before execution. Explicit verdicts and permission denials never trigger a retry.
- Round 7 exited successfully. Six reads, one edit, Docker startup and one Chromium run all completed. The only code change was committing the SQLite insert. The agent clicked the demo login, entered “Buy milk”, saved it, asserted its presence, reloaded and asserted its presence again. The server accepted the write with 201 and returned 200 after reload. No handholding, failed tool calls or approval prompts occurred. Independent verification confirmed the blank-note test, anonymous 401 and two fresh notes surviving both reload and a container restart with a fresh login. Test containers were stopped afterward.

The final 27B run retained the 131072-token context and 2560 MiB host cache. For main prompts over 5000 tokens, excluding the first cold request and short reviews, the runner evaluated 18243 of 88876 input tokens across six follow-ups. Five reused context. The last request rebuilt 16029 tokens in 16.7 seconds after the runner evicted a 1540 MiB entry. Round 3 rebuilt 12 of 17 follow-ups. The trajectories differed, so these are observed outcomes rather than a controlled speed comparison.

The isolated Chromium path was exercised on a local loopback Compose project. Desktop and personal Opera selection were covered by routing tests. No personal browser session was used for this benchmark.

## Separate checks

- Real Git amendment adcb41b in a disposable repository produced continue for creating the game and done for the amendment alone in the verdict filter. The historical goal was left untouched.
- An isolated CLI with simulated provider output suppressed raw command markup and stopped after one format retry. This does not establish live goal completion across every model response.
- The same 131072-token 27B profile accepted four matching prompts before and after the RAM cache change. A/B/C/repeated-A times in seconds were 22.791/10.433/10.359/1.039 before and 10.422/10.319/10.335/1.036 after. Warm performance was effectively unchanged. During the development task the runner reported 2961 MiB cached against the new 4096 MiB limit. Memory pressure remains a concern.
