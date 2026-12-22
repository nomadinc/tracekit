# Exact alias-only control restoration correction

Historical publication committed and reconciled:158orders/155people/475exactpostimages, capture5d77b9d8f5bdd7d1c4e684eaf79221cf15ab2be5017de67ffb21f64395443045. NormalCore restored. Original4control restoration aborted beforeCOMMIT with SQLSTATEP0001; all4currentrows still exactly match their held captures. No retry occurred.

Provider log: Exact4control postimage drift; no restore. Read-only proof: unqualified r resolves to captured jsonb column rather than runtime table row; flawedpredicate true, qualifiedruntime_row predicate false. Rename only readiness table aliases and3to_jsonb references to runtime_row. No changedcaptures,predicates,privileges,versions,DMLscope or timeouts. Original failedSQL/signatures/evidence preserved. CorrectedSQL remains private at the exact path/hash inrequest.json.

NativePG17ordinaryrole/actualversiontrigger/controlsnapshot:3/3PASS. Originalguard rejects/nochanges; corruptedpostimage rejects/nochanges; correctedtransaction restores exact4controls,versions7to8,cursorsunchanged.

Owner locally typesRESTORE and signs this exact revised request using existingkey. That signature explicitly authorizes only the identified alias-corrected4row restoration. No historicalpublicationretry or historicalrollback. Existing already restoredCore remainsnormal; exact existingtemporaryfirewall rule removal stays separately owner-published. STOP unchanged. Execute immediately after exactsignedrequest/currentCAS checks; no blindretry.
