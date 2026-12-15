import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Downloads the framework files from cdn.myfi.ws once per test run, before any test worker starts, into
// node_modules/.cache/live-cdn. Workers serve them from there (serveLiveCdn in site.mjs), so no test waits on the
// network for them. When each worker downloaded them itself, a busy machine made those downloads stall past their
// time limit, and tests failed waiting for the loader or a component. Files not listed here, such as the shared pages
// in d/, are still downloaded by a worker the first time a page asks for them.
// Several runs can use these files at once, such as Publish's screenshots and the tests Task Proxy runs. So a run
// never empties the folder: it replaces each file whole, and other runs read either the old copy or the new one.
// Emptying it left the screenshots without the framework partway through, and they timed out (2026-12-15).
// This file is the same in every site. playwright.config.mjs and vitest.config.mjs run it as globalSetup.

const LIVE_CDN_ORIGIN = 'https://cdn.myfi.ws';
// Vitest's run and Playwright's each keep their own copy (live-cdn-vitest and live-cdn), so the two running at once,
// as Task Proxy runs them, never delete or rewrite the files the other is serving.
export const LIVE_CDN_CACHE = fileURLToPath(new URL(`../../node_modules/.cache/${process.env.VITEST ? 'live-cdn-vitest' : 'live-cdn'}`, import.meta.url));
const ATTEMPTS = 4;
const TIMEOUT = 15000;
const AT_ONCE = 16;

async function download(path) {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(`${LIVE_CDN_ORIGIN}/${path}`, { signal: AbortSignal.timeout(TIMEOUT) });
            if (response.status < 500 || attempt === ATTEMPTS) {
                return { status: response.status, contentType: response.headers.get('content-type'), body: Buffer.from(await response.arrayBuffer()) };
            }
        } catch (error) {
            if (attempt === ATTEMPTS) return null;
        }
        await new Promise(resolve => setTimeout(resolve, 500 * attempt));
    }
}

/** Puts a file in place in one step, so whatever reads it meanwhile never gets part of one. */
export function writeWhole(target, body) {
    mkdirSync(dirname(target), { recursive: true });
    const partial = `${target}.${randomUUID()}.partial`;
    try {
        writeFileSync(partial, body);
        renameSync(partial, target);
    } catch (error) {
        rmSync(partial, { force: true });
        // Windows refuses to replace a file while another run is reading it. That run's copy does as well.
        if (!existsSync(target)) throw error;
    }
}

function save(dir, path, file) {
    writeWhole(join(dir, path), file.body);
    return { status: file.status, contentType: file.contentType };
}

export default async function globalSetup() {
    // The local-cdn project, and the unit tests' local-cdn mode (WEBUI_CDN_ROOT), serve the framework from a MyFiCDN
    // checkout, so they need nothing from the live CDN.
    const args = process.argv.join(' ');
    if (/--project[= ]local-cdn\b/.test(args) && !/--project[= ](?!local-cdn\b)/.test(args)) return;
    if (process.env.WEBUI_CDN_ROOT) return;
    await downloadFramework(LIVE_CDN_CACHE);
    // Workers get the environment global setup leaves, so only this run's workers use this run's files.
    process.env.LIVE_CDN_CACHE = LIVE_CDN_CACHE;
}

/** The files in a folder and its folders, as paths from it with forward slashes. */
function filesIn(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

/** Brings a folder's copy of the framework up to date with the live CDN, while other runs may be reading it. */
export async function downloadFramework(dir) {
    const index = {};
    const lists = {};
    for (const path of ['webui/components.json', 'icons/all.json']) {
        const file = await download(path);
        if (!file || file.status !== 200) continue;
        index[path] = save(dir, path, file);
        try { lists[path] = JSON.parse(file.body.toString('utf8').replace(/^﻿/, '')); } catch { }
    }
    const paths = ['css/webui.min.css', 'webui/loader.min.js', 'js/mdparse.min.js', 'roles.json'];
    for (const name of lists['webui/components.json'] || []) {
        if (typeof name === 'string' && name.startsWith('webui-')) paths.push(`webui/${name.slice('webui-'.length)}.min.js`);
    }
    for (const icon of lists['icons/all.json'] || []) {
        if (typeof icon?.name === 'string') paths.push(`icons/${icon.name}.webui`);
    }
    // The unit tests keep other files here that a page asked for, such as the shared pages in d/, so those are brought up
    // to date too, and removed once the CDN no longer has them.
    const listed = new Set([...paths, ...Object.keys(index), 'index.json']);
    const others = new Set(filesIn(dir).filter(path => !listed.has(path) && !path.endsWith('.partial')));
    paths.push(...others);
    let next = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        while (next < paths.length) {
            const path = paths[next++];
            const file = await download(path);
            if (others.has(path)) {
                if (file?.status === 200) save(dir, path, file);
                else if (file?.status === 404) rmSync(join(dir, path), { force: true });
            } else if (file) index[path] = save(dir, path, file);
        }
    }));
    writeWhole(join(dir, 'index.json'), JSON.stringify(index));
}
