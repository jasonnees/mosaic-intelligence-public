# Security policy

Mosaic Income's published application is a static website. Portfolio inputs are
calculated in the visitor's browser. Feed keys and deployment credentials belong
only in the data/deployment jobs; they must never be placed in `web/`.

To report a suspected vulnerability, use this repository's **Security → Report a
vulnerability** feature when it is enabled. If it is unavailable, contact the
repository owner privately through an established channel. Do not post access
tokens, personal financial data, or exploit details in a public issue.

The owner must enable GitHub private vulnerability reporting before advertising
it as an active reporting channel. No guaranteed response time is offered.

Daily security checks, dependency updates, incident handling, and activation
requirements are documented in [the security runbook](docs/SECURITY.md).

Security checks are not a penetration test or a guarantee against compromise.
