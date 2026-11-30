# B4 (bundle BB): one image for the two server processes, the gateway API and the connectors service.
# Dependencies are installed inside the image (Linux), not taken from the host's node_modules. No secret is
# copied: .env and keys are excluded by .dockerignore, and every value arrives as a compose environment variable.
FROM node:26.13.1-alpine
RUN npm install --global pnpm@12.23.0
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter "@seyvixa/api..." --filter "@seyvixa/connectors..."
