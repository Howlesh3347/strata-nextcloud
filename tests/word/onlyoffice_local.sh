D=/var/www/onlyoffice/documentserver; C=/etc/onlyoffice/documentserver
id ds >/dev/null 2>&1 || useradd -r ds
mkdir -p /var/log/onlyoffice/documentserver/{docservice,converter} /var/lib/onlyoffice/documentserver/App_Data/{cache/files,docbuilder} $D/../Data/.private $D/../Data/custom-fonts $D/fonts /etc/nginx/includes
cat > $C/local.json <<'J'
{"services":{"CoAuthoring":{"token":{"enable":{"request":{"inbox":true,"outbox":true},"browser":true},"inbox":{"header":"Authorization","inBody":false},"outbox":{"header":"Authorization","inBody":false}},"secret":{"browser":{"string":"local-only-secret"},"inbox":{"string":"local-only-secret"},"outbox":{"string":"local-only-secret"},"session":{"string":"local-only-secret"}},"request-filtering-agent":{"allowPrivateIPAddress":true,"allowMetaIPAddress":true}}},"storage":{"fs":{"secretString":"localstore"}}}
J
cp $C/nginx/includes/*.conf /etc/nginx/includes/; rm -f /etc/nginx/sites-enabled/default
sed -e 's/listen 0.0.0.0:80;/listen 127.0.0.1:8082;/' -e '/listen \[::\]/d' -e 's/verysecretstring/localstore/' $C/nginx/ds.conf.tmpl > /etc/nginx/conf.d/ds.conf
touch /etc/nginx/includes/ds-cache.conf; grep -q cache_tag /etc/nginx/includes/ds-cache.conf || echo 'set $cache_tag "local1";' > /etc/nginx/includes/ds-cache.conf
chown -R ds:ds /var/log/onlyoffice /var/lib/onlyoffice $D/../Data $C
pkill -x docservice; pkill -x converter; nginx -t 2>&1 | tail -2; pgrep nginx >/dev/null && nginx -s reload || nginx
export NODE_ENV=production-linux NODE_CONFIG_DIR=$C NODE_DISABLE_COLORS=1 APPLICATION_NAME=onlyoffice PKG_NATIVE_CACHE_PATH=/tmp/.cache
(cd $D/server/DocService && nohup ./docservice > /var/log/onlyoffice/documentserver/docservice/out.log 2>&1 &)
(cd $D/server/FileConverter && LD_LIBRARY_PATH=$D/server/FileConverter/bin nohup ./converter > /var/log/onlyoffice/documentserver/converter/out.log 2>&1 &)
