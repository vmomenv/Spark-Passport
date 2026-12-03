# TLS certificates

Production mounts Let's Encrypt certificates here:

```
deploy/certs/live/passport.spark-app.store/fullchain.pem
deploy/certs/live/passport.spark-app.store/privkey.pem
```

Generate them with certbot on the host, for example:

```bash
sudo certbot certonly --standalone -d passport.spark-app.store
sudo cp -r /etc/letsencrypt/live /etc/letsencrypt/archive deploy/certs/
```

Private keys are ignored by git and must never be committed.
