# Security policy

ProMarket is a marketplace for service professionals and their customers in Israel. It is in early development: no
ProMarket environment holds real customer data yet. We still want to hear about every weakness, now while it is cheap to
fix.

## Reporting a vulnerability

The repository is private, so reports come from people who already have access. Tell the project owner (listed in
`CLAUDE.md`) directly and privately. Do not describe a vulnerability in an issue, pull request or discussion.

A useful report says:

- what is affected (file and line, endpoint, or AWS resource);
- how to reproduce it, step by step;
- what an attacker gains: another business's data, someone else's account, a secret, higher privileges.

We acknowledge a report within 3 business days and tell you what we will do about it within 10. There is no bug
bounty.

## What we care about most

- **Tenant isolation:** one business reading or changing another business's data.
- **Authorization:** an endpoint that does more than the caller's role allows.
- **Personal data:** customer or professional details (names, phones, messages) that leak into logs, audit records, error messages or URLs.
- **Secrets:** a credential, token or connection string anywhere in this repository, its history, issues or
  Actions logs.

## Testing rules

- Test only against code you run yourself (`docker-compose.local.yml` starts the local stack). Do not test against
  any deployed environment: it runs on free-tier quotas, and a scan can take it down for the team.
- No denial-of-service, load testing, spam or social engineering.
- Stop and report as soon as you see data that is not yours.

## Supported versions

Only the `main` branch is supported. There are no releases yet.
