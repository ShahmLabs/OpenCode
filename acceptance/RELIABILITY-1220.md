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

## Separate checks

- Real Git amendment adcb41b in a disposable repository produced continue for creating the game and done for the amendment alone in the verdict filter. The historical goal was left untouched.
- An isolated CLI with simulated provider output suppressed raw command markup and stopped after one format retry. This does not establish live goal completion across every model response.
- The same 131072-token 27B profile accepted four matching prompts before and after the RAM cache change. A/B/C/repeated-A times in seconds were 22.791/10.433/10.359/1.039 before and 10.422/10.319/10.335/1.036 after. Warm performance was effectively unchanged. During the development task the runner reported 2961 MiB cached against the new 4096 MiB limit. Memory pressure remains a concern.
