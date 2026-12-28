# Run by Amplify (see amplify.jsonc) to assemble the public site in dist/.
set -e
rm -rf dist
mkdir dist
cp *.html *.js *.css *.woff2 jersey-OFL.txt dist/
cp node_modules/@aws-amplifygen3/backend-client-js/dist/umd/amplifygen3.js dist/
cp node_modules/qrcode-generator/dist/qrcode.js dist/
# Both values are public: the database's access rules decide what anyone can do with them.
# They are empty until the app has a backend, which keeps accounts hidden.
printf "window.TERINO_BACKEND = { url: '%s', key: '%s' };\n" \
  "$AMPLIFY_BACKEND_URL" "$AMPLIFY_BACKEND_PUBLISHABLE_KEY" > dist/config.js
