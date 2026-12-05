#!/bin/sh
systemctl daemon-reload || true
systemctl enable miiboost-helper.service || true
systemctl restart miiboost-helper.service || true
