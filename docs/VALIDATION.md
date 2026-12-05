# V8 import validation

- Imported from the approved V8 stable snapshot (`fc7a433bf386`), not the old 8765 application.
- All 50 original static files match the approved snapshot SHA256 byte for byte, including architecture, characters, animation, UI, vendor and GLB files.
- Independently served the repository at loopback port 8772 with `python3 tools/run_portable.py 8772 --host 127.0.0.1`.
- Requested and hash-checked all 50 static files over HTTP: 50/50 returned 200 and matched; no missing relative module imports.
- Seven GLB containers have valid glTF 2 headers and exact declared lengths.
- Browser rendered 1F, switched to 2F and changed camera angle; no captured console errors. Default demo roster: 13 members. The private user's existing browser state was not imported or modified.
- Credential pattern checks covered private-key headers, GitHub/OpenAI/AWS token formats and long literal credential assignments; no matches in the upload set. Excluded member/layout exports, browser storage, local runtime state, archives, machine launch agents and historical deployment scripts. This is a scoped source scan, not a claim that all security properties are formally proven.
- No Cloudflare bindings, workflows, custom domains, Access rules or production settings were added or changed. Retained root-static/no-build deployment. main is not merged or directly updated.
- Cloudflare Pages cannot execute Python; existing live-status functionality is testable with the local Python server, while Pages uses the application's existing demo fallback. No AI/trading/VPS backend is introduced.
- Branch preview / Cloudflare check results should be reviewed separately after push. Access-protected previews may require the owner's login for visual review.
