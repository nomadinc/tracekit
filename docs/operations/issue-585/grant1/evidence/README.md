# Current R01 evidence — defect reproduced, not fixed

See [R01 limitation/contract return](../G2-P01-R01.md), r01-native-tests.log and r01-results.json. Test assertion PASS includes two observed unauthorized COMMIT outcomes; it is not acceptance of the security property. No replacement guard exists. Earlier evidence below is historical.

# G2-P01 final focused evidence

See [bounded correction](../G2-P01.md) and g2-p01-native-tests.log / g2-p01-offline-tests.log / g2-p01-native-catalog.json for the current correction. Earlier logs and observations below are retained historical evidence; provider/host capabilities have not been re-probed in this offline correction. No production operations were performed.

# Actual supplementary evidence

All provider/database operations in this assignment were read-only. Source baseline and production runtime remain a4b59a33c11c259b00730c3d629644d32e6561fb and70b031df1099368fe94d8676055a04181867aec249ea9effdc47c47067334247. Current proposed identities do not exist in production. No credentials were activated.

Provider capability receipts distinguish verified identity, technical permission and nomination. Cloudflare existing OAuth was expired and GET user/accounts returned403; no refresh. Vercel authenticated user/OWNER and exact project/team verified. Supabase current SQL identitypostgres, DB ownerpostgres, bootstrap Supabaseadmin OID10, PG170006 and source RLS/FKs verified. No personal provider email, key, password or customer payload is included. mac-tls.json records an actual credential-free verified chain/hostname handshake; public CA must be compared to Dashboard before owner trust acceptance. SSH capability probe timed out before authentication; no new key/port/permission tried. Existing Terminal UI control is unavailable, so actual host profile still requires the supplied read-only operator receipt.

Native tests execute only explicit local Unix socket/private PostgreSQL17.11, with TCP disabled. A disposable non-superuser CREATEROLE/BYPASSRLS schema operator models actual Supabasepostgres, and bootstrap-only installation models the separately required provider managed authority. Roles/objects are disposed afterward. They are supplementary role/policy tests, not a replay of accepted migration/application/OP01/OP02 evidence and not production authentication/custodian acceptance.

Native:6tests, including full158synthetic order publication as ordinary role,155people,475record private capture and exact rollback; source rowlock-only UPDATE privileges cannot perform metadata mutations; foreign-person RLS denial and complete cross-connection memberships; extra schedule/active run visible; bootstrap owner membership removed only by privileged installer; inactive role/activation/approval guards; scoped observer projection and unauthorized caller rejection. Offline:4tests, exact recipe/SQL checksums, expiry/replay fence, credential helper disabled before prompt/write and exact revocation filters/foreign-role denial. Logs are unedited stdout/stderr. Accepted runtime sources/roles and cohort hash are separately pinned in accepted-baseline.json.

The automated service and metadata observer are proposals requiring bounded security acceptance. No claim that accounts alone or two roles controlled by one owner supply independent human authorization. Same-host use requires enforced namespace/credential/controller isolation; otherwise activation remains blocked.
