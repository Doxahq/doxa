# Custom domain certificates

A custom domain needs a certificate at Cloudflare before it can serve HTTPS.
There are two ways to get it. `docs_domains.certificate_method` holds the
choice for one domain.

| Method | Use | Order |
|---|---|---|
| null | The platform default (`CLOUDFLARE_CUSTOM_HOSTNAME_SSL_METHOD`, `http` when it is not set) | The CNAME record first, then the certificate |
| `txt` | An address that has a live site now | The certificate first, then the CNAME record |

`http` is also a permitted value. It gives the first order for one domain, on
any platform default.

With `http`, visitors of a live site see a certificate error from the DNS
change until Cloudflare issues the certificate. `txt` prevents this. The add
form of the dashboard asks "This address has a live site now". The answer
starts as yes for a project that a docs import made. The MCP tool `add_domain`
has the same option.

## The `txt` flow

1. Doxa creates the Cloudflare custom hostname with `ssl.method: "txt"`. The
   customer adds two records. They do not move the site:
   - a CNAME record `_acme-challenge.<hostname>`, from
     `ssl.dcv_delegation_records`. With it, Cloudflare adds the validation
     values itself, now and at each renewal;
   - a TXT record `_cf-custom-hostname.<hostname>`, from
     `ownership_verification`. It makes the hostname active before its DNS
     points to Cloudflare.
2. Cloudflare issues the certificate. The domain gets `verified` when the
   hostname and the certificate are active.
3. The dashboard shows the CNAME record. The customer changes it.
4. The routing check reaches Doxa. Then the domain is live.

`docsDomainPreparationStage` (`packages/contracts/src/docs-domain-setup.ts`)
tells the step of a domain. The dashboard and the MCP tools both read it.

### Between steps 2 and 4

The domain is verified, but its address still opens the old site. This state
is `verification_status = 'verified'` with `routing_status = 'pending'`. The
routing check stays `pending` until it passes once. A failure after that is a
real failure (`failed`).

- The status is "Ready for the DNS change", not "Needs attention".
- The resolver answers for the hostname, and its pages are pre-rendered. So
  the site works as soon as the DNS change reaches a visitor.
- `<slug>.doxa.page` does not redirect to the domain, and Doxa does not show
  the domain as the address of the docs. Both start when the routing check
  passes.
- The "active" email goes out when the routing check first passes.
- The cron checks the domain every 5 minutes for 30 days after it was added,
  then hourly.

### Validation retries

Cloudflare looks for the records often at first, then only every 4 hours. After
7 days without success it deletes the hostname. An unchanged `PATCH` starts the
schedule again. Doxa sends it for a `txt` domain that waits for a record:

- when a person or an agent checks the domain;
- when the cron checks a domain that is older than 24 hours;
- on each check while the certificate is active and only the hostname waits.

Doxa does not restart a validation that uses one-time TXT values, because
Cloudflare can replace a value that the customer just added. These values are
the fallback when the API returns no delegation record.

### Renewal

The delegation CNAME must stay. With it, Cloudflare renews the certificate
without work. Without it, Cloudflare documents that a hostname without a
wildcard can renew over HTTP, when its DNS points to Doxa and no CAA record
blocks the certificate authority.

The ownership TXT record can go after the domain is live. Before that it must
stay, because Cloudflare can check it again.

## Limits

- **The customer's DNS zone is on Cloudflare.** Cloudflare does not support the
  ownership TXT check in this setup. The certificate still comes first, but the
  hostname becomes active only after the CNAME change. The dashboard shows the
  CNAME record when the certificate is active, and it explains this case. The
  address can be offline for a few minutes: "Check again" after the change makes
  Cloudflare look at once, and the cron does the same every 5 minutes.
- **An old `_acme-challenge` TXT record** blocks the delegation. The customer
  must delete it.
- **A CAA record** that does not permit the certificate authority blocks both
  methods. The dashboard shows the message from Cloudflare.
- The method of a domain does not change. To use the other one, delete the
  domain and add it again.

## Lock for imported sites

A domain can be added at any time. But while old URLs of a docs import do not
resolve or were not checked, the API holds back the CNAME target: `dnsRecord`
is null and `dnsLocked` is true. The records of step 1 are not locked. The rule
is in `apps/api/src/services/docs-import/domain-lock.ts`. A person can accept
the missing URLs on the import page, which opens the lock. A domain whose CNAME
record already points to Doxa is never locked. A subpath has no CNAME record,
so this lock does not apply to it.

## Sources

Cloudflare for SaaS documentation:
[zero-downtime migration](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/domain-support/hostname-validation/zero-downtime-migration/),
[pre-validation](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/domain-support/hostname-validation/pre-validation/),
[backoff schedule](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/domain-support/hostname-validation/backoff-schedule/),
[delegated DCV](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/security/certificate-management/issue-and-validate/validate-certificates/delegated-dcv/),
[TXT validation](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/security/certificate-management/issue-and-validate/validate-certificates/txt/).
