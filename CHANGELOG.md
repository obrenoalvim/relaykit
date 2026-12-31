# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed

- The dashboard reaches the gateway. The browser blocked every call because the gateway sent no CORS headers, so all services showed as unknown.
- The timeout also covers the response body: a service that stops in the middle of an answer no longer holds the request forever.
- Service names in the diagram are no longer cut.
- Vowels with accents count as syllables.
- A half-open circuit lets a single probe through instead of every waiting call, and late results from before the circuit opened no longer change it.
- A 4xx response (except 408 and 429) is not retried and does not count against the circuit.
- Invalid or oversized request bodies get a JSON error instead of the Express HTML page with a stack trace.

### Security

- `express`, `qs` and `jsdom` updated, which closes published security flaws.
- Next.js updated from 16.3.5 to 16.5.3, which closes published security flaws.
