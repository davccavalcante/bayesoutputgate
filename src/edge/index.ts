// Node-free barrel for edge runtimes and the browser. The entire BayesOutputGate core, including the
// SHA-256 audit trail, runs here unchanged because it uses the Web Crypto API rather than a Node
// built-in. Only the node entry point touches the filesystem.

export * from "../index.js";
