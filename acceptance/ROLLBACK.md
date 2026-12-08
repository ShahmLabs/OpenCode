# Rollback

This evaluation created reports and private evaluation artifacts. It did not change the original ZIP, production OpenCode config, installed model, AWAC routing, external services or plugins. Keep the private manifest and raw evidence for resumption. No service or model rollback is required.

For future experiments, capture the harness config hashes, repository commit, active runner digest, context and residency before changing anything. Use a disposable guest snapshot, per-run config and separate adapter/output paths. Restore the guest snapshot or discard the candidate and verify the original route and fixture results before repeating a baseline. Keep full raw traces private and preserve earlier results as append-only run evidence.
