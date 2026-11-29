// T1.4: starts the connectors service. Listens on all interfaces inside the container; docker-compose puts it
// on internal_net only and publishes no port (Blueprint 6.2).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildConnectorApp } from "./server.ts";

const credential = process.env.CONNECTOR_GATEWAY_CREDENTIAL ?? "";
if (credential === "" || credential.startsWith("REPLACE_ME")) {
  throw new Error("CONNECTOR_GATEWAY_CREDENTIAL is missing or still a placeholder");
}
const dataDir = process.env.CONNECTOR_DATA_DIR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const app = buildConnectorApp({ gatewayCredential: credential, dataDir });
await app.listen({ host: "0.0.0.0", port: Number(process.env.CONNECTOR_PORT ?? 4100) });
