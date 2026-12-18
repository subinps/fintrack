import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '../..');

/**
 * Hygiene assertions run against git's own view of the tree (tracked files,
 * ignore decisions) rather than matching .gitignore text, so a harmless
 * reformat cannot fail them and a rule that stops working cannot pass.
 * The one content scan kept is the PII sweep, where the file contents are
 * themselves the behaviour under test.
 */
const git = (args: string[]): string =>
    execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' });

const isIgnored = (relativePath: string): boolean => {
    try {
        execFileSync('git', ['check-ignore', '-q', relativePath], { cwd: REPO_ROOT });
        return true;
    } catch {
        return false;
    }
};

describe('repository OSS hygiene (SEC-18)', () => {
    it('does not keep tracked scratch tests or bundled agent skills', () => {
        const tracked = git(['ls-files']).split('\n');
        assert.equal(tracked.includes('backend/tests/tmp-settle.test.ts'), false);
        assert.equal(tracked.some((file) => file.startsWith('mobile/.agents/')), false);
        assert.equal(fs.existsSync(path.join(REPO_ROOT, 'mobile/.agents')), false);
    });

    it('tracks no .env files other than .env.example templates', () => {
        const trackedEnvFiles = git(['ls-files'])
            .split('\n')
            .filter((file) => /(^|\/)\.env(\..+)?$/.test(file));
        assert.ok(trackedEnvFiles.length > 0, 'the .env.example templates are tracked');
        assert.deepEqual(
            trackedEnvFiles.filter((file) => !file.endsWith('.env.example')),
            [],
            'only .env.example templates may be tracked',
        );
    });

    it('ignores .env variants and agent scratch dirs, but not .env.example', () => {
        for (const ignored of ['backend/.env', 'backend/.env.local', 'frontend/.env.production', 'mobile/.env', 'mobile/.agents/notes.md']) {
            assert.equal(isIgnored(ignored), true, `${ignored} must be git-ignored`);
        }
        for (const tracked of ['backend/.env.example', 'frontend/.env.example', 'mobile/.env.example']) {
            assert.equal(isIgnored(tracked), false, `${tracked} must stay trackable`);
        }
    });

    it('contains no personal email/author test PII in backend test files', () => {
        const forbiddenPattern = new RegExp(['sub', 'in'].join(''), 'i');
        const testFiles = fs.readdirSync(path.join(REPO_ROOT, 'backend/tests')).filter((f) => f.endsWith('.ts'));
        for (const file of testFiles) {
            const content = fs.readFileSync(path.join(REPO_ROOT, 'backend/tests', file), 'utf8');
            assert.equal(forbiddenPattern.test(content), false, `Found personal identifier in backend/tests/${file}`);
        }
    });

    it('keeps README free of broken relative links and inaccurate single-user / local-only claims', () => {
        const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
        assert.equal(readme.includes('single-user by design'), false);
        assert.equal(readme.includes('docs/screenshots/'), false);
        assert.equal(readme.includes('AGENT.md'), false);
        assert.equal(readme.includes('CHANGELOG.md'), false);
        assert.equal(readme.includes('.mlai/CONVENTIONS.md'), false);
        assert.equal(readme.includes('ALLOW_SIGNUP'), true);
        assert.equal(readme.includes('ENCRYPTION_KEY'), true);

        const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;
        for (const match of readme.matchAll(linkPattern)) {
            const target = match[1].split('#')[0].trim();
            if (!target || /^https?:\/\//i.test(target) || /^mailto:/i.test(target)) continue;
            assert.equal(
                fs.existsSync(path.join(REPO_ROOT, target)),
                true,
                `Broken relative link in README.md: ${target}`,
            );
        }
    });
});
