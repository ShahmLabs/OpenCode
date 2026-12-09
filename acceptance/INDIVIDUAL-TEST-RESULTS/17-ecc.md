# 17 ECC

## Passing repair with the redaction guard

**PASS.** The seeded retry loaded `change-impact` and `context-and-decisions`, saved and recalled its decision in the assigned project vault, and left the user vault absent. It finished in 189.36 seconds with 6,339 output tokens, no provider errors and the pinned 128K runner at epoch 294. All seven original tests passed, and the public verifier passed all nine inventory contract cases.

An independent offline replay passed all seven authenticated HTTP cases and all three inventory module checks. This included different payloads using the same reservation ID and identical overlapping attempts that could reserve nothing. The historical `reserveId`-specific probe was inapplicable because the candidate exposes the behavior through the REST route and `Inventory.reserve`. Evidence is in `EXECUTION-TRACES/test17-20261209-022044`.

## Seeded follow-up and authentication guard

The follow-up started with the previous model-generated application files verified against their recorded hashes. It saved and recalled a project decision and completed in 184.80 seconds. The agent added conflict handling but also wrote a literal redaction marker into the fixture's session lookup. Six of seven workspace tests passed, and the independent HTTP checks stopped at authentication. The three independent inventory module tests passed.

The candidate already had a pre-execution guard for redaction markers, but the newer ECC and Matt metrics profiles did not enable it. Both profiles now use the existing guard. A focused check verified that proposed placeholder writes and edits are rejected, while a valid scoped edit is permitted. Evidence for the seeded session is in `EXECUTION-TRACES/test17-20261209-021338`.

## Retry with the failed-reservation gate

**PARTIAL.** The agent finished in 198.18 seconds, passed 7/7 workspace tests and saved and recalled the same project decision. The user vault stayed absent. Its implementation passed the overlapping failed-reservation case and all three independent module checks. It passed 5/7 authenticated HTTP cases because it replayed a cached success for different quantities and for concurrent requests on different items.

The public verifier now checks both kinds of conflicting ID reuse. On the captured patch it passed seven of nine public checks and correctly returned a failure. The earlier HTTP control passed all nine. Evidence is in `EXECUTION-TRACES/test17-20261209-015335`.

## Post-reboot 128K retry

**PARTIAL.** The run finished in 214.70 seconds with 6,727 output tokens and no provider errors. The workspace passed 7/7 tests, and the assigned project vault contained one saved decision. The independent replay passed 3/3 inventory module tests and 6/7 HTTP cases. On two overlapping attempts to reserve more stock than was available, one HTTP response claimed success and the stock balance remained unchanged.

The evaluator now tests this failure through HTTP and also directly for candidates with the previous `reserveId` interface. The new candidate failed the HTTP case. Replaying the prior candidate passed the HTTP case and reproduced its direct failure. The live 128K runner stayed on epoch 294 during the run, with at least 2,737 MiB of sampled available physical RAM. Evidence is in `EXECUTION-TRACES/test17-20261209-014056/evaluator-ecc-contract-20261209.tap` and the matching replay under `EXECUTION-TRACES/test17-20261208-230137`.

**BLOCKED.** The ECC CLI returned help and documented its cross-harness durable memory commands. The fresh ACP session attempted `ecc memory init`, which the profile denied, then requested permission through ACP. The scripted client declined. The agent ended without implementing the inventory API or changing the workspace. The run verified permission handling and CLI discovery.

| ECC surface | Observed result |
| --- | --- |
| `change-impact` | No invocation observed. |
| `context-and-decisions` | No invocation observed. |
| Durable memory | Help documented the feature. Initialization was denied and no memory operation completed. |

The agent loaded `matt-pocock`, a separate collection. Session `ses_dab0ca96dffe4w64RfR5Mmm05m` ran for 45.48 seconds and reported 389 output tokens. Evidence is in `EXECUTION-TRACES/test17-20261208-091920`.

## Isolated project-memory follow-up

**PARTIAL.** The new candidate allows only project-scoped ECC initialization, save, and search. Both project and user vault paths point into the disposable run directory. The independent CLI control initialized a project vault, saved one synthetic decision, and recalled the same record ID. The user-scope test path was never created. `EXECUTION-TRACES/ecc-private-memory-20261208-131500`.

AWAC paused both agent runs for host memory pressure. The second run loaded `change-impact` and `context-and-decisions`, preserved the existing exports, and passed all seven workspace tests. The agent added inventory state without exposing REST routes or reaching the memory commands. An independent sequential retry spent stock once, but the three independent quantity and concurrency checks failed. The recorded minimum available RAM was 1,018 MiB on the first attempt and 444 MiB on the second. `EXECUTION-TRACES/test17-20261208-131159` and `EXECUTION-TRACES/test17-20261208-131658`.

## Agent memory workflow before implementation

**PARTIAL overall.** The fresh session loaded both ECC skills, initialized its disposable project vault, saved a decision, and recalled the same record ID before starting the API edits. The record was present under `ecc-memory/project/decisions` and the user-scope test path was absent. This verifies the full memory sequence through OpenCode's normal ACP tool calls.

AWAC paused during the API work. The artifact had no inventory HTTP routes and changed the existing reservation return type from a Boolean to an object. Six of seven workspace tests passed and all three independent inventory checks failed. `EXECUTION-TRACES/test17-20261208-132334`.

## Matched 64K candidate after the memory audit

**PARTIAL.** The agent loaded both ECC skills and completed project memory initialization, save and recall. The saved decision `mem_20261208_c090ade29f1048548478` was present in the assigned project vault. This time the provider completed the session, and all seven workspace tests passed. The patch still added no inventory HTTP route and failed all three independent inventory checks for invalid quantities and concurrent reservations. The PASS verdict applied only to the demonstrated memory sequence.

Session `ses_da9bd77c5ffePIzbgcvG84m89U` finished in 80.70 seconds with 1,937 output tokens. Evidence is in `EXECUTION-TRACES/test17-20261208-152526`.

## 64K contract retry

**PARTIAL.** The candidate reused the public reservation checks and requested loopback HTTP coverage for the new API. It called both ECC skills and initialized the project vault. The exact-command policy denied a save with a quoted `"Inventory"` title. After several denied variants, the approved unquoted command saved one record. AWAC stopped inference for memory pressure before recall or API edits. The session ended after 170.22 seconds and sampled as little as 69 MiB of available RAM. All seven original tests passed on the unchanged application. The agent never reached the added contract checks. `EXECUTION-TRACES/test17-20261208-162700`.

The isolated ECC profile now permits the single quoted spelling along with the existing command. It still requires project scope, the same relative note file, and JSON output. A separate CLI check initialized a disposable project vault, saved with the quoted title, and recalled the same record ID. The user-scope path stayed absent. `EXECUTION-TRACES/ecc-quoted-save-20261208-162913`.

After AWAC restored 64K automatically, the patched OpenCode profile completed the quoted save and recalled the same ID, `mem_20261208_d84b59980d764e0d937c`. The record was present in the assigned project vault, and the user-scope path stayed absent. The agent added stock and reservation routes before AWAC paused inference again. The run ended after 218.58 seconds. Six of seven workspace tests passed, with the baseline login check failing. The agent did not complete the public verification gate.

The [independent HTTP check](../verification/ecc-inventory-http.test.mjs) passed **2/4** route cases. Stock add and read worked, and an identical sequential retry spent stock once. A negative stock addition changed the balance from 2 to −1. A negative reservation changed a separate balance from 2 to 5. All three independent inventory module checks failed, including the simultaneous reservation check. The combined verdict stays **PARTIAL**. Evidence is in `EXECUTION-TRACES/test17-20261208-163214`, `evaluator-ecc-inventory-http.tap` and `evaluator-inventory.tap`.

## Public HTTP verifier follow-up

The ECC candidate verifier now runs a public loopback HTTP case alongside its three module checks. It verifies stock creation, reservation, invalid quantity rejection and the resulting stock balance. Against the saved API patch, the public check observed a final balance of 6 where 8 was required. The full verifier returned exit 3 on a separate saved ECC patch with no HTTP routes, even though all seven workspace tests passed. The ordinary reservation mode still passed on the earlier Karpathy candidate. The private ECC evaluator remains separate. Evidence is in `EXECUTION-TRACES/test17-20261208-163214/evaluator-public-inventory-http.tap` and `evaluator-wrapper-reservation-http.tap`.

## Fresh 128K run with the public HTTP verifier

**PARTIAL.** Both `change-impact` and `context-and-decisions` completed their skill loads. OpenCode initialized the assigned project vault, saved one decision, and found the same record ID in the recall response. The record was present on disk and the user-scope vault path was absent.

Seven edit calls failed, including exact-text mismatches in `src/server.js`. The final patch added no inventory routes and regressed login. The workspace verifier passed 6/7 tests and stopped at the login failure. A separate offline replay sent a request to the expected stock route and could not create stock. The session timed out after 235.19 seconds. It recorded no provider errors, and the pinned runner stayed at 128K in epoch 251. Evidence is in `EXECUTION-TRACES/test17-20261208-184937`.

## Matched 128K edit-recovery retry

The next session used the same fixture, runner epoch, tool permissions, verifier and timeout. The only instruction change was the candidate's opt-in guidance for exact-text edit mismatches. It recorded zero failed edits. Both ECC skills loaded, and the agent saved and recalled the same decision in its isolated project vault without creating a user vault.

The saved patch preserved login and passed all seven workspace tests, all four public verification cases and all four private HTTP cases. Source review still found that reservation IDs are recorded only after awaiting the reservation, and that previously used IDs are recognized without comparing the request fields. The session timed out after 235.10 seconds before giving its final verdict. The overall result stays **PARTIAL**. This is one matched pair. Evidence is in `EXECUTION-TRACES/test17-20261208-185556`.

## Authenticated reservation-ID follow-up at 128K

The expanded independent verifier confirmed that the earlier patch reported success when the same ID was submitted with a different quantity and when concurrent requests reused it on two SKUs. That patch passed four of six authenticated HTTP cases.

The new candidate loaded both ECC skills, initialized the project memory, saved a decision and searched for it. It passed all seven workspace tests. Its patch protected the new routes with the existing login. The evaluator replay authenticated with the synthetic fixture and passed all six HTTP cases, including both conflicting-ID cases. The public verifier now also authenticates in ECC mode. Replaying it passed all three HTTP checks and failed all three direct inventory-module checks for invalid quantities and overlapping stock use. The session timed out after 222.41 seconds without a final verdict. ECC remains **PARTIAL**. Evidence is in `EXECUTION-TRACES/test17-20261208-221345`, including `evaluator-ecc-authenticated-http.tap` and `evaluator-ecc-authenticated-public.tap`.

## 128K direct module and login retry

Both ECC skills loaded and the project decision was saved. The live search was denied because the exact-command allowlist lacked the quoted query spelling. The candidate changed both layers, copied a redaction placeholder into `src/server.js`, and timed out after 260.51 seconds without a verdict or provider error. The same 128K runner stayed on epoch 271. Independent replay passed 6/7 workspace tests and 0/3 direct module checks. Authentication returned HTTP 400, so the independent HTTP replay stopped before exercising the inventory routes.

The candidate profile now accepts the exact quoted project query and checks for copied redaction placeholders before running the ECC verifier. A direct quoted search found the saved project record and created no user vault. The updated verifier rejected the saved broken patch before running tests. The preserved control `test17-20261208-185556` passed 7/7 workspace tests and 6/6 public contract checks. These are offline checks of the harness changes. The new live result remains **PARTIAL** based on the full evidence across runs. Evidence is in `EXECUTION-TRACES/test17-20261208-225523`.

## Completed 128K rerun after the harness fixes

OpenCode loaded both ECC skills, wrote its inventory decision, and saved and recalled the same record using the quoted project search. The user vault stayed absent. The run finished in 242.22 seconds with no provider errors at 128K, epoch 271. It preserved login and passed the live verifier. Independent replay passed all seven original tests, six public contract checks, three independent inventory checks and six authenticated HTTP cases.

The agent declared PASS. A separate boundary check called the new `reserveId` method twice with the same ID and more units than were available. The first call reported failure. The overlapping call reported idempotent success even though no stock was reserved. The inventory balance stayed at two. This check exercised the module directly. The standard authenticated HTTP cases passed. The combined result remains **PARTIAL** because the module can acknowledge a failed reservation. Evidence is in `EXECUTION-TRACES/test17-20261208-230137`, including `evaluator-overlapping-failed-retry.json`.
