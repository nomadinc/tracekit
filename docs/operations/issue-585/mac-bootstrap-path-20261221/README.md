# Minimal Mac root-bootstrap path correction — offline only

Owner selected preparation of this correction during Grant D completion. Actual Mac `/etc` is a symlink to`/private/etc`; the unchanged accepted `root_file()` rejects any symlinked parent. Installing a bootstrap at`/etc/...` would therefore fail even with correct ownership/mode. No root files were created to discover this.

Two changed source lines only: import`sys`, select fixed`/private/etc/tracekit-owner-release/issue585-admin.json` when`sys.platform=='darwin'`; retain exact fixed`/etc/...` onLinux/other supported Unix hosts. No search, fallback, environment flag or caller-supplied bootstrap path. `root_file`, owner-file custody, signature/manifest/deadline/STOP/SQL checks are unchanged. The Linux path is unchanged.

Six focused tests PASS: Darwin selection; Linux selection; caller environment cannot redirect; actual Mac alias refused and canonical public root-owned file readable; direct symlink/nonroot file refused; CLI remainsdisabled. Tests touch no privileged path and read only a public root-owned hosts file without printing it. No production adapter activation, credential access, root installation, permission or STOP modification occurred.

The default23-file template is disabled and has no execution SQL/cutoff. Its manifest is included; any final execution still requires the separately signed fresh24th artifact and all previously accepted controls. Core/UI candidates remain the actually deployed/staged9631c339e source; no rebuild is necessary for this manual-adapter-only correction.

Request WS-022 ACCEPT/AMEND/BLOCKED for this exact fixed-path portability delta only. A-S01/U-C01/U-C02 and all closed migration/kernel/controller/issuer/cohort findings remainaccepted and unchanged.
