# Security

This is a personal project. Email the maintainer at placeholder@mail.com for security issues instead of opening a public issue.
There is no security bounty or response-time SLA.

If a secret leaks:

1. Revoke the leaked key or credential.
2. Rotate it and update all local and CI configuration.
3. Remove it from Git history with `git filter-repo` if it was committed.
4. Force-push the rewritten branch only after coordinating dependent checkouts.
