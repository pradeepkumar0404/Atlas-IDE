# Security API

No privileged host security scanner API exists. The sample scanner uses only `workspace.read`, Atlas's directory/file broker, and local pattern matching. It is heuristic and can report false positives or miss secrets. `securityTools` and `networkTools` contribution metadata is not connected to Atlas UI.
