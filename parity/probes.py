"""Shared fake canaries for the parity redaction scenarios (#738, #754).

These are test values, not credentials. Kept in a standard-library module so
the runner and the checks use exactly the same probes.
"""

API_KEY_PROBE = "sk-test-CMPFAKE1234567890abcdefghijklmnop"
PASSWORD_PROBE = "hunter2-cmp-fake"
