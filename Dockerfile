FROM mcr.microsoft.com/playwright:v1.59.1-jammy
WORKDIR /app
COPY . .
RUN npm install --no-audit --no-fund
CMD ["sh","-lc","xvfb-run -a node_modules/.bin/tsx fsn-pull.ts \"$FSN_USER\" \"$FSN_PASS\" \"$FSN_LAST4\" 2>&1"]
