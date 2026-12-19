// Registers the "@/..." resolver for the domain sanity checks. Dev-only.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register('./alias-loader.mjs', pathToFileURL('./scripts/'));
