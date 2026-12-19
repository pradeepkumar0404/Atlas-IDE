# `.atlas-ext` package format

`.atlas-ext` is a ZIP archive containing `atlas-extension.json` at its root and extension files at relative paths. The built-in packer writes deterministic, deflated entries and reports SHA-256. The installer rejects encrypted or unsupported entries, absolute/traversal paths, symlinks, duplicate output files, CRC mismatches, archives over 100 MB, over 10,000 entries, and over 200 MB uncompressed content; each file is limited to 30 MB. Extraction occurs in a staging directory before manifest validation and atomic install/update.

Dependencies are not installed during extraction. Package scripts are never run. The extension may bundle compiled output, but `node_modules` and `.git` are excluded from folder packaging. A signature verification interface exists, but signature creation/verification is not configured. SHA-256 detects corruption; it does not authenticate a publisher.
