---
'@ice/runtime': patch
'@ice/jsx-runtime': patch
---

Support React 19 alongside React 18. Keep route matching independent of React so production builds load the correct renderer. Preserve document metadata and links during hydration and navigation, including custom meta components. Emit component declarations that work with React 18 and React 19 types.

Forward React's JSX types through the ICE JSX entry points so TypeScript projects can use ICE as their `jsxImportSource`.
