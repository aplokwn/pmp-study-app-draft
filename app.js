// === START OF app.js ===
const $ = (id) => document.getElementById(id);

class StudyApp {
    constructor() {
        this.concepts = [];
        this.topics = [];
        this.weakPoints = new Set();
        this.activeDeck = [];
        this.currentIndex = 0;
        this.stats = { correct: 0, skipped: 0, total: 0 };
        this.currentMode = 'matcher';
        this.practiceScope = 'all';
        this.selectedTopic = 'all';
        this.quizDirection = 'term-to-def';
        this.deckSize = '30';
        this.answered = false;
        this.browseRendered = false;
        this.init();
    }

    async init() {
        this.loadWeakPoints();
        this.ensureMarkButtonExists();
        this.setupEventListeners();
        await this.loadNotes();
    }

    ensureMarkButtonExists() {
        if (!$('matcherMarkBtn')) {
            const card = document.querySelector('.concept-card');
            if (card) {
                card.style.flexDirection = 'column';
                card.style.gap = '14px';
                const btn = document.createElement('button');
                btn.id = 'matcherMarkBtn';
                btn.type = 'button';
                btn.className = 'concept-item-mark-btn';
                btn.textContent = '☆ Mark Weak';
                card.appendChild(btn);
            }
        }
    }

    normalizeKey(term) {
        return term.toLowerCase().replace(/\s+/g, ' ').trim();
    }

    cleanText(raw) {
        if (!raw) return '';
        return raw
            .replace(/\$\$(.*?)\$\$/g, ' $1 ')
            .replace(/\$([^$]+)\$/g, '$1')
            .replace(/\\text(?:bf)?\{([^}]*)\}/g, '$1')
            .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1 / $2)')
            .replace(/\\(?:longrightarrow|rightarrow|Longrightarrow)/g, '→')
            .replace(/\\supset/g, '⊃')
            .replace(/\\times/g, '×')
            .replace(/\\pm/g, '±')
            .replace(/\\%/g, '%')
            .replace(/\\\$/g, '$')
            .replace(/\*\*([^*]+)\*\*/g, '$1')
            .replace(/\*([^*]+)\*/g, '$1')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/\s+/g, ' ')
            .trim();
    }

    async loadNotes() {
        try {
            const res = await fetch('data/note.md');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const md = await res.text();
            this.ingestMarkdown(md, 'data/note.md');
        } catch (err) {
            console.error('Could not fetch data/note.md:', err);
            const promptEl = $('conceptPrompt') || $('conceptTerm');
            if (promptEl) {
                promptEl.textContent = 'Open via GitHub Pages or Live Server so data/note.md can load.';
            }
            if ($('loadErrorBanner')) $('loadErrorBanner').style.display = 'block';
        }
    }

    ingestMarkdown(md, sourceName) {
        const lines = md.replace(/\r\n/g, '\n').split('\n');
        const concepts = [];
        const topicSet = new Set();
        const seen = new Set();
        const skipSections = new Set(['contents', 'introduction', 'a final note']);
        const skipTerms = new Set([
            'what should you do?', 'what should you do first / do next?',
            'what should have been done?', 'what should you not do?',
            'remember', 'we value', 'outcome', 'outcomes', 'cycle'
        ]);

        let started = false;
        let h2 = '';
        let h3 = '';

        const add = (rawTerm, rawDef) => {
            const term = this.cleanText(rawTerm).replace(/[:=–—-]+$/, '').trim();
            const definition = this.cleanText(rawDef);
            if (!term || !definition || term.length < 2 || term.length > 85 || definition.length < 10) return;
            if (skipTerms.has(term.toLowerCase())) return;

            const topic = h2 && h3 ? `${h2} › ${h3}` : (h2 || h3 || 'General');
            let finalTerm = term;
            let key = this.normalizeKey(finalTerm);

            if (seen.has(key) && h3) {
                finalTerm = `${term} (${h3})`;
                key = this.normalizeKey(finalTerm);
            }
            if (seen.has(key)) return;

            seen.add(key);
            topicSet.add(topic);
            concepts.push({ id: concepts.length, key, term: finalTerm, definition, topic });
        };

        for (let i = 0; i < lines.length; i++) {
            const raw = lines[i];
            const line = raw.trim();
            if (!started) {
                if (line.startsWith('# ')) started = true;
                continue;
            }

            const hMatch = line.match(/^(#{2,3})\s+(.+)/);
            if (hMatch) {
                if (hMatch[1].length === 2) { h2 = this.cleanText(hMatch[2]); h3 = ''; }
                else { h3 = this.cleanText(hMatch[2]); }
                continue;
            }
            if (skipSections.has(h2.toLowerCase())) continue;

            // Parse Markdown Tables
            if (line.startsWith('|')) {
                const tLines = [];
                while (i < lines.length && lines[i].trim().startsWith('|')) {
                    tLines.push(lines[i].trim());
                    i++;
                }
                i--;
                this.parseTable(tLines, add);
                continue;
            }

            // Parse Bold Bullets + Indented Sub-bullets / Formulas
            const indent = raw.match(/^\s*/)[0].length;
            const bMatch = line.match(/^(?:[-*+]|\d+\.)?\s*\*\*([^*]+?)\*\*(?:\s*\*\([^)]+\)\*)?\s*(?::|\s=)\s*(.*)$/)
                || line.match(/^(?:[-*+]|\d+\.)?\s*\*\*([^*]+?)(?::|=)\*\*\s*(.*)$/);

            if (bMatch) {
                let def = bMatch[2] || '';
                const subs = [];
                while (i + 1 < lines.length) {
                    const nextRaw = lines[i + 1];
                    const nextTrim = nextRaw.trim();
                    if (!nextTrim) break;
                    const nextIndent = nextRaw.match(/^\s*/)[0].length;
                    if (nextTrim.startsWith('$$') && nextTrim.endsWith('$$')) {
                        subs.push(nextTrim);
                        i++;
                    } else if (nextIndent > indent && /^(?:[-*+]|\d+\.)\s+/.test(nextTrim)) {
                        const child = nextTrim.replace(/^(?:[-*+]|\d+\.)\s+/, '');
                        subs.push(child);
                        const childMatch = child.match(/^\*\*([^*]+?)(?::\*\*|\*\*:)\s*(.+)$/);
                        if (childMatch && this.cleanText(childMatch[2]).length >= 20) {
                            add(childMatch[1], childMatch[2]);
                        }
                        i++;
                    } else {
                        break;
                    }
                }
                if (subs.length > 0) {
                    const joined = subs.map(s => this.cleanText(s)).join(' • ');
                    def = (!def || def.endsWith(':')) ? `${def.replace(/:$/, '')} ${joined}`.trim() : `${def} (${joined})`;
                }
                add(bMatch[1], def);
            }
        }

        this.concepts = concepts;
        this.topics = Array.from(topicSet);
        this.browseRendered = false;

        if ($('docStats')) $('docStats').textContent = `${concepts.length} concepts loaded from ${sourceName}`;
        if ($('loadErrorBanner')) $('loadErrorBanner').style.display = 'none';
        if ($('matcherCardArea')) $('matcherCardArea').style.display = 'block';

        this.populateTopics();
        this.updateBadges();
        this.buildDeckAndStart();
    }

    parseTable(tLines, add) {
        if (tLines.length < 3) return;
        const split = (r) => r.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
        const headers = split(tLines[0]).map(h => this.cleanText(h));
        if (!split(tLines[1]).every(c => /^:?-{2,}:?$/.test(c))) return;

        const h0 = headers[0].toLowerCase();
        if (['name', 'stakeholders', 'req # (unique id)', 'defects', 'early start (es)'].includes(h0)) return;

        const rows = tLines.slice(2).map(split);
        if (rows.length === 1 && headers.length >= 2) {
            rows[0].forEach((cell, idx) => {
                if (headers[idx] && this.cleanText(cell).length >= 15) add(headers[idx].replace(/^\d+\.\s*/, ''), cell);
            });
        } else if (headers.length === 2) {
            rows.forEach(r => { if (r[0] && r[1]) add(r[0], r[1]); });
        } else if (headers.length === 4 && headers[1].toLowerCase() === 'description') {
            rows.forEach(r => {
                if (r[0] && r[1]) add(`${this.cleanText(r[0])} (Threat)`, r[1]);
                if (r[2] && r[3]) add(`${this.cleanText(r[2])} (Opportunity)`, r[3]);
            });
        } else {
            rows.forEach(r => {
                if (r.length < 3) return;
                if (h0 === '#' && r[1] && r[3]) {
                    add(r[1], `Process Group: ${this.cleanText(r[2])} • Output: ${this.cleanText(r[3])}`);
                } else if (h0 === 'rank' && r[1]) {
                    add(`${this.cleanText(r[1])} Structure`, `Authority: ${this.cleanText(r[2])} • Budget: ${this.cleanText(r[3] || '')}`);
                } else if (r[0]) {
                    const details = headers.slice(1).map((h, idx) => r[idx + 1] && h.toLowerCase() !== 'visual logic' ? `${h}: ${this.cleanText(r[idx + 1])}` : '').filter(Boolean).join(' • ');
                    add(r[0], details);
                }
            });
        }
    }

    populateTopics() {
        const html = [`<option value="all">All Topics (${this.concepts.length})</option>`]
            .concat(this.topics.map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`))
            .join('');
        if ($('matcherTopicSelect')) $('matcherTopicSelect').innerHTML = html;
        if ($('browseTopicSelect')) $('browseTopicSelect').innerHTML = html;
    }

    setupEventListeners() {
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.addEventListener('click', () => this.switchMode(btn.dataset.mode));
        });

        const handleFile = (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => this.ingestMarkdown(ev.target.result, file.name);
            reader.readAsText(file);
        };
        if ($('mdFileInput')) $('mdFileInput').addEventListener('change', handleFile);
        if ($('bannerFileInput')) $('bannerFileInput').addEventListener('change', handleFile);

        if ($('matcherTopicSelect')) $('matcherTopicSelect').addEventListener('change', (e) => {
            this.selectedTopic = e.target.value;
            this.practiceScope = 'all';
            this.buildDeckAndStart();
        });
        if ($('quizDirectionSelect')) $('quizDirectionSelect').addEventListener('change', (e) => {
            this.quizDirection = e.target.value;
            this.displayConcept();
        });
        if ($('deckSizeSelect')) $('deckSizeSelect').addEventListener('change', (e) => {
            this.deckSize = e.target.value;
            this.buildDeckAndStart();
        });
        if ($('exitWeakPracticeBtn')) $('exitWeakPracticeBtn').addEventListener('click', () => {
            this.practiceScope = 'all';
            this.buildDeckAndStart();
        });

        $('skipBtn')?.addEventListener('click', () => { this.stats.skipped++; this.updateStats(); this.currentIndex++; this.displayConcept(); });
        $('showAnswerBtn')?.addEventListener('click', () => this.showAnswer());
        $('nextBtn')?.addEventListener('click', () => { this.currentIndex++; this.displayConcept(); });
        $('matcherMarkBtn')?.addEventListener('click', () => {
            const cur = this.activeDeck[this.currentIndex];
            if (cur) this.toggleWeakPoint(cur.key);
        });

        $('clearWeakPointsBtn')?.addEventListener('click', () => {
            if (confirm('Clear all weak points?')) {
                this.weakPoints.clear();
                this.saveWeakPoints();
                this.updateBadges();
                this.displayWeakPoints();
            }
        });
        $('practiceWeakPointsBtn')?.addEventListener('click', () => {
            if (this.weakPoints.size === 0) return;
            this.practiceScope = 'weak-points';
            this.switchMode('matcher');
            this.buildDeckAndStart();
        });

        $('searchInput')?.addEventListener('input', () => this.displayBrowse());
        $('browseTopicSelect')?.addEventListener('change', () => this.displayBrowse());
    }

    switchMode(mode) {
        this.currentMode = mode;
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
        document.querySelectorAll('.mode-section').forEach(s => s.classList.remove('active'));
        const map = { 'matcher': 'matcher-mode', 'weak-points': 'weak-points-mode', 'browse': 'browse-mode' };
        $(map[mode])?.classList.add('active');

        if (mode === 'weak-points') this.displayWeakPoints();
        if (mode === 'browse' && !this.browseRendered) {
            this.displayBrowse();
            this.browseRendered = true;
        }
    }

    shuffle(arr) {
        const a = [...arr];
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    buildDeckAndStart() {
        if (!this.concepts.length) return;
        let pool = this.practiceScope === 'weak-points'
            ? this.concepts.filter(c => this.weakPoints.has(c.key))
            : (this.selectedTopic === 'all' ? this.concepts : this.concepts.filter(c => c.topic === this.selectedTopic));

        if (!pool.length) {
            this.practiceScope = 'all';
            pool = this.concepts;
        }

        let deck = this.shuffle(pool);
        if (this.deckSize !== 'all' && this.practiceScope !== 'weak-points') {
            deck = deck.slice(0, parseInt(this.deckSize, 10) || 30);
        }

        this.activeDeck = deck;
        this.currentIndex = 0;
        this.stats = { correct: 0, skipped: 0, total: 0 };

        if ($('activePracticeBadge')) {
            $('activePracticeBadge').textContent = this.practiceScope === 'weak-points'
                ? `⭐ Weak Points (${deck.length})`
                : (this.selectedTopic === 'all' ? 'All Topics' : this.selectedTopic);
        }
        if ($('exitWeakPracticeBtn')) {
            $('exitWeakPracticeBtn').style.display = this.practiceScope === 'weak-points' ? 'inline' : 'none';
        }

        this.updateStats();
        this.displayConcept();
    }

    displayConcept() {
        if (!this.activeDeck.length) return;
        if (this.currentIndex >= this.activeDeck.length) {
            const acc = this.stats.total ? Math.round((this.stats.correct / this.stats.total) * 100) : 0;
            alert(`Session Complete!\nCorrect: ${this.stats.correct}/${this.stats.total} (${acc}%)\nSkipped: ${this.stats.skipped}`);
            this.buildDeckAndStart();
            return;
        }

        const c = this.activeDeck[this.currentIndex];
        this.answered = false;
        const termToDef = this.quizDirection === 'term-to-def';

        const promptEl = $('conceptPrompt') || $('conceptTerm');
        if (promptEl) promptEl.textContent = termToDef ? c.term : c.definition;
        if ($('conceptTopicTag')) $('conceptTopicTag').textContent = c.topic;
        this.updateMarkBtnUI(c.key);

        const getVal = (item) => termToDef ? item.definition : item.term;
        const correctVal = getVal(c);
        const sameTopic = this.shuffle(this.concepts.filter(x => x.key !== c.key && x.topic === c.topic));
        const otherTopic = this.shuffle(this.concepts.filter(x => x.key !== c.key && x.topic !== c.topic));
        const choices = [correctVal];

        for (const cand of [...sameTopic, ...otherTopic]) {
            if (choices.length >= 4) break;
            const v = getVal(cand);
            if (!choices.includes(v)) choices.push(v);
        }

        const box = $('matcherOptions');
        box.innerHTML = '';
        this.shuffle(choices).forEach(opt => {
            const btn = document.createElement('button');
            btn.className = 'option-btn';
            btn.textContent = opt;
            btn.addEventListener('click', () => this.selectOption(opt, correctVal, btn));
            box.appendChild(btn);
        });

        $('currentIndex').textContent = this.currentIndex + 1;
        $('totalCount').textContent = this.activeDeck.length;
        $('progressFill').style.width = `${((this.currentIndex + 1) / this.activeDeck.length) * 100}%`;

        const fb = $('matcherFeedback');
        fb.className = 'matcher-feedback';
        fb.textContent = '';

        $('skipBtn').style.display = 'inline-block';
        $('showAnswerBtn').style.display = 'inline-block';
        $('nextBtn').style.display = 'none';
    }

    selectOption(selected, correctVal, btn) {
        if (this.answered) return;
        this.answered = true;
        const ok = selected === correctVal;
        if (ok) this.stats.correct++;
        this.stats.total++;

        const fb = $('matcherFeedback');
        fb.classList.add('show', ok ? 'correct' : 'incorrect');
        fb.textContent = ok ? '✓ Correct!' : `✗ Incorrect. Answer: "${correctVal}"`;

        document.querySelectorAll('.option-btn').forEach(b => {
            if (b.textContent === correctVal) b.classList.add('correct');
            else if (b === btn && !ok) b.classList.add('incorrect');
            b.disabled = true;
        });

        $('skipBtn').style.display = 'none';
        $('showAnswerBtn').style.display = 'none';
        $('nextBtn').style.display = 'inline-block';
        this.updateStats();
    }

    showAnswer() {
        if (this.answered || !this.activeDeck[this.currentIndex]) return;
        this.answered = true;
        const c = this.activeDeck[this.currentIndex];
        const correctVal = this.quizDirection === 'term-to-def' ? c.definition : c.term;

        const fb = $('matcherFeedback');
        fb.classList.add('show', 'correct');
        fb.textContent = `Answer: "${correctVal}"`;

        document.querySelectorAll('.option-btn').forEach(b => {
            if (b.textContent === correctVal) b.classList.add('correct');
            b.disabled = true;
        });
        $('skipBtn').style.display = 'none';
        $('showAnswerBtn').style.display = 'none';
        $('nextBtn').style.display = 'inline-block';
    }

    updateStats() {
        $('correctCount').textContent = this.stats.correct;
        $('skippedCount').textContent = this.stats.skipped;
        const acc = this.stats.total ? Math.round((this.stats.correct / this.stats.total) * 100) : 0;
        $('accuracy').textContent = `${acc}%`;
    }

    updateMarkBtnUI(key) {
        const btn = $('matcherMarkBtn');
        if (!btn) return;
        const marked = this.weakPoints.has(key);
        btn.classList.toggle('marked', marked);
        btn.textContent = marked ? '⭐ Weak Point' : '☆ Mark Weak';
    }

    updateBadges() {
        const count = this.concepts.filter(c => this.weakPoints.has(c.key)).length;
        if ($('weakCountBadge')) $('weakCountBadge').textContent = count;
        if ($('totalConceptBadge')) $('totalConceptBadge').textContent = this.concepts.length;
    }

    toggleWeakPoint(key) {
        if (this.weakPoints.has(key)) this.weakPoints.delete(key);
        else this.weakPoints.add(key);
        this.saveWeakPoints();
        this.updateBadges();

        const cur = this.activeDeck[this.currentIndex];
        if (cur && cur.key === key) this.updateMarkBtnUI(key);
        if (this.currentMode === 'browse') this.displayBrowse();
        if (this.currentMode === 'weak-points') this.displayWeakPoints();
    }

    saveWeakPoints() {
        localStorage.setItem('pmpWeakKeys', JSON.stringify(Array.from(this.weakPoints)));
    }

    loadWeakPoints() {
        try {
            const raw = localStorage.getItem('pmpWeakKeys');
            if (raw) this.weakPoints = new Set(JSON.parse(raw));
        } catch (_) {
            this.weakPoints = new Set();
        }
    }

    displayWeakPoints() {
        const box = $('weakPointsList');
        const list = this.concepts.filter(c => this.weakPoints.has(c.key));
        if (!list.length) {
            box.innerHTML = '<p class="empty-state">No weak points marked yet.</p>';
            $('clearWeakPointsBtn').style.display = 'none';
            $('practiceWeakPointsBtn').style.display = 'none';
            return;
        }
        $('clearWeakPointsBtn').style.display = 'inline-block';
        $('practiceWeakPointsBtn').style.display = 'inline-block';
        box.innerHTML = list.map(c => `
            <div class="weak-point-item">
                <div class="weak-point-term">${c.term}</div>
                <div class="weak-point-definition">${c.definition}</div>
                <button class="weak-point-remove" data-key="${c.key.replace(/"/g, '&quot;')}">Remove</button>
            </div>
        `).join('');
        box.querySelectorAll('.weak-point-remove').forEach(b => {
            b.addEventListener('click', () => this.toggleWeakPoint(b.dataset.key));
        });
    }

    displayBrowse() {
        const box = $('browseList');
        const q = ($('searchInput')?.value || '').toLowerCase().trim();
        const topic = $('browseTopicSelect')?.value || 'all';
        const filtered = this.concepts.filter(c =>
            (topic === 'all' || c.topic === topic) &&
            (!q || c.term.toLowerCase().includes(q) || c.definition.toLowerCase().includes(q))
        );

        if ($('browseResultsCount')) {
            $('browseResultsCount').textContent = `Showing ${filtered.length} of ${this.concepts.length} concepts`;
        }

        box.innerHTML = filtered.map(c => {
            const m = this.weakPoints.has(c.key);
            return `
                <div class="concept-item">
                    <div class="concept-item-header">
                        <div class="concept-item-term">${c.term}</div>
                        <button class="concept-item-mark-btn ${m ? 'marked' : ''}" data-key="${c.key.replace(/"/g, '&quot;')}">
                            ${m ? '⭐ Marked' : '☆ Mark'}
                        </button>
                    </div>
                    <div class="concept-item-definition">${c.definition}</div>
                </div>
            `;
        }).join('');

        box.querySelectorAll('.concept-item-mark-btn').forEach(b => {
            b.addEventListener('click', () => this.toggleWeakPoint(b.dataset.key));
        });
    }
}

let app;
document.addEventListener('DOMContentLoaded', () => {
    app = new StudyApp();
});
// === END OF app.js ===
