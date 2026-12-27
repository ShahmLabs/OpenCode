# 07 Fallow

**PASS.** OpenCode activated the `fallow` skill, confirmed Fallow 3.54.0 and ran separate duplication and dead-code analyses. The final response reported one clone group between `customer.ts` and `supplier.ts`, with 30 duplicated lines and 29.4% duplication. It accurately reported four unused files, three unused fixture dependencies, one dependency cycle and zero unused exports.

The evaluator matched the findings against the independent Fallow JSON reference. The model's delivered duplication output contained a redacted numeric `token_count` field, which made the JSON invalid. The other reported duplication fields matched the reference. Preserve raw machine-readable output separately when measuring the impact of redaction.

Session `ses_dacea519fffeFqBGQprry4XA5W`. Wall time was 67.39 seconds and completed steps reported 962 output tokens. Private evidence is in `EXECUTION-TRACES/test07-20261208-003738` under the evaluation root.

## Rendering from a saved analysis

On the same synthetic fixture, Fallow 3.54.0 rendered byte-identical Markdown in five pairs when comparing a fresh combined analysis plus render against rendering from the saved JSON. Median elapsed time fell from 0.420 s to 0.061 s after the initial analysis. In a separate copy, a new unused module was absent from the old render and appeared after fresh analysis. The skill now directs repeated renders to the same snapshot and calls for a fresh analysis after source, scope, configuration or version changes.
