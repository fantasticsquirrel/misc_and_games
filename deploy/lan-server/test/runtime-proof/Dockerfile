FROM ubuntu:24.04
COPY policy-rc.d /usr/sbin/policy-rc.d
RUN chmod 0755 /usr/sbin/policy-rc.d && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 postgresql-16 postgresql-client-16 iproute2 procps passwd openssl ca-certificates && rm -rf /var/lib/apt/lists/*
