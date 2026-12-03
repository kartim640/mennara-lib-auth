---
"@mennara/auth": minor
---

`watchSessionLiveness` re-checks a tab's session when the tab becomes visible, gains focus, and every 60 seconds while visible, and calls `onEnded` once when the session has ended (sign-out spec SO-17, APP-01).
