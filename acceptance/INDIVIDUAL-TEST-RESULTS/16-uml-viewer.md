# 16 UML Viewer

**BLOCKED.** The installed wrapper returned UML Viewer help, which describes a diagram window and companion-driven display. The only attempted viewer launch that reached PowerShell failed with a parser error before the executable ran. The headless profile allowed help and inspection and supplied no viewer desktop or companion. The session generated no diagram, displayed no dependency graph and returned no quality metric.

The agent loaded the generic `opencode` skill and made 41 shell calls, 38 of which recorded errors. No final verdict was captured before the timeout.

Session `ses_dab106279ffe6jiSqnzeGQ860w` ran for 241.37 seconds and reported 6,593 output tokens across 49 completed steps. Evidence is in `EXECUTION-TRACES/test16-20261208-091518`.

## Offline renderer qualification

The evaluator ran the installed UML Viewer generator on a fresh fixture and captured the real viewer window on a software-rendered Xvfb display. The generated graph contains three modules and four dependency edges. Orders and Notifications form a cycle, and Report depends on both. The fixed candidate launcher supports rendering without a cloud companion. No architecture coverage or mutation metrics were supplied. Private evidence is in `EXECUTION-TRACES/uml-evaluator-20261208-152024`, and the [fixed launcher](../Invoke-UmlViewerFixture.ps1) was also verified separately on the disposable copy.

## OpenCode offline visualization rerun

**PASS for the offline fixture visualization.** OpenCode invoked the fixed launcher, identified all four dependency edges and reported the absence of supplied quality metrics. The evaluator verified the generated EDN and captured PNG. The renderer used the isolated software display. The interactive cloud companion and its regeneration workflow were outside the run.

Session `ses_da9b85f90ffenkdAQbPfSjQyfZ` completed in 107.72 seconds with 2,219 output tokens. Evidence is in `EXECUTION-TRACES/test16-20261208-153103`.

## 128K offline diagram reload

**PASS for dependency rendering and local mailbox reload.** The launcher generated the original policy and a second policy that hides the Report-to-Notifications edge. It displayed the original on Xvfb, sent a local `:display` command, and captured the updated view from the same window. The viewer emptied the mailbox queue. Independent screenshot inspection confirmed four arrows in the original view and three in the regenerated view. All 27 original fixture files retained their hashes.

The 128K OpenCode candidate invoked the launcher and reported all four original dependencies in 73.59 seconds with zero provider errors. Windows and Kali did not resolve the Grok executable, so the cloud companion itself remains unverified. The fixture supplied no architecture quality snapshots. Evidence is in `EXECUTION-TRACES/uml-mailbox-20261208-195533` and `EXECUTION-TRACES/test16-20261208-195631`.

## 128K rerun with measured quality metrics

**PASS for available quality metrics.** The evaluator generated LCOV from the pristine fixture tests. Crapper scored `notify`, `addOrder` and `report` at complexity 1, coverage 100% and CRAP 1.0 each. The installed viewer loaded the snapshot, changed the CRAP badge color on all three modules and reloaded the revised diagram. All 27 original fixture files retained their hashes.

OpenCode reported all four dependencies and the three measured rows. It described the C badge as complexity, although the viewer grades it using CRAP, and implied the M badge had mutation results. No mutation snapshot was supplied. The run completed in 68.48 seconds at 128K without provider errors. Evidence is in `EXECUTION-TRACES/test16-20261208-200001`, including both screenshots and `crap.edn`.
