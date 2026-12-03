// Study App - Main Application Logic

class StudyApp {
    constructor() {
        this.concepts = [];
        this.weakPoints = new Set();
        this.currentIndex = 0;
        this.stats = {
            correct: 0,
            skipped: 0,
            total: 0
        };
        this.currentMode = 'matcher';
        this.answered = false;
        this.selectedOption = null;
        this.practiceMode = 'all'; // 'all' or 'weak-points'

        this.init();
    }

    async init() {
        await this.loadConcepts();
        this.setupEventListeners();
        this.loadWeakPoints();
        this.startMatcher();
    }

    async loadConcepts() {
        try {
            // Parse markdown and extract concepts
            const response = await fetch('data/pmp-notes.md');
            const markdown = await response.text();
            this.concepts = this.parseMarkdown(markdown);
            console.log(`Loaded ${this.concepts.length} concepts`);
        } catch (error) {
            console.error('Error loading concepts:', error);
            this.concepts = this.getDefaultConcepts();
        }
    }

    parseMarkdown(markdown) {
        const concepts = [];
        const lines = markdown.split('\n');
        
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            
            // Look for definition patterns: "**Term:** Definition" or "* **Term:** Definition"
            const boldPattern = /\*\*([^*]+)\*\*:\s*(.+)/;
            const match = line.match(boldPattern);
            
            if (match) {
                const term = match[1].trim();
                let definition = match[2].trim();
                
                // Clean up markdown formatting
                definition = definition
                    .replace(/\*\*/g, '')
                    .replace(/\*/g, '')
                    .replace(/`/g, '')
                    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
                    .trim();
                
                if (term && definition && definition.length > 10) {
                    concepts.push({
                        id: concepts.length,
                        term: term,
                        definition: definition
                    });
                }
            }
        }
        
        return concepts.length > 0 ? concepts : this.getDefaultConcepts();
    }

    getDefaultConcepts() {
        return [
            {
                id: 0,
                term: "Project",
                definition: "Temporary endeavor undertaken to create a unique product, service, or result"
            },
            {
                id: 1,
                term: "Project Manager",
                definition: "Person assigned by the performing organization to lead the team responsible for delivering business value"
            },
            {
                id: 2,
                term: "Scope Creep",
                definition: "When scope or features are added that were not planned for and not approved"
            },
            {
                id: 3,
                term: "Risk",
                definition: "An uncertain event or condition that, if it occurs, has a positive or negative effect on project objectives"
            },
            {
                id: 4,
                term: "Stakeholder",
                definition: "Anyone affected or who thinks they are affected by the project"
            },
            {
                id: 5,
                term: "Work Breakdown Structure",
                definition: "Hierarchical decomposition of the total scope of work to be carried out by the project team"
            },
            {
                id: 6,
                term: "Critical Path",
                definition: "The longest sequence of activities which determines the shortest time to complete the project"
            },
            {
                id: 7,
                term: "Earned Value",
                definition: "The value of work actually completed at a given point in time"
            }
        ];
    }

    setupEventListeners() {
        // Navigation
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.addEventListener('click', (e) => this.switchMode(e.target.dataset.mode));
        });

        // Matcher controls
        document.getElementById('skipBtn').addEventListener('click', () => this.skip());
        document.getElementById('showAnswerBtn').addEventListener('click', () => this.showAnswer());
        document.getElementById('nextBtn').addEventListener('click', () => this.nextConcept());

        // Weak points
        document.getElementById('clearWeakPointsBtn').addEventListener('click', () => this.clearAllWeakPoints());
        document.getElementById('practiceWeakPointsBtn').addEventListener('click', () => this.practiceWeakPoints());

        // Search
        document.getElementById('searchInput').addEventListener('input', (e) => this.filterConcepts(e.target.value));
    }

    switchMode(mode) {
        this.currentMode = mode;
        
        // Update nav buttons
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.classList.remove('active');
        });
        event.target.classList.add('active');

        // Update sections
        document.querySelectorAll('.mode-section').forEach(section => {
            section.classList.remove('active');
        });

        const modeMap = {
            'matcher': 'matcher-mode',
            'weak-points': 'weak-points-mode',
            'browse': 'browse-mode'
        };

        document.getElementById(modeMap[mode]).classList.add('active');

        if (mode === 'matcher') {
            this.startMatcher();
        } else if (mode === 'weak-points') {
            this.displayWeakPoints();
        } else if (mode === 'browse') {
            this.displayBrowse();
        }
    }

    startMatcher() {
        const conceptsToUse = this.practiceMode === 'weak-points' 
            ? this.concepts.filter(c => this.weakPoints.has(c.id))
            : this.concepts;

        if (conceptsToUse.length === 0) {
            alert('No concepts available for this mode');
            return;
        }

        this.currentIndex = 0;
        this.answered = false;
        this.selectedOption = null;
        this.practiceMode = 'all';
        this.displayConcept(conceptsToUse);
    }

    displayConcept(conceptsToUse) {
        if (this.currentIndex >= conceptsToUse.length) {
            this.showResults(conceptsToUse);
            return;
        }

        const concept = conceptsToUse[this.currentIndex];
        this.answered = false;
        this.selectedOption = null;

        // Display term
        document.getElementById('conceptTerm').textContent = concept.term;

        // Generate shuffled options
        const options = this.generateOptions(concept, conceptsToUse);
        this.displayOptions(options, concept);

        // Update progress
        document.getElementById('currentIndex').textContent = this.currentIndex + 1;
        document.getElementById('totalCount').textContent = conceptsToUse.length;
        const progress = ((this.currentIndex + 1) / conceptsToUse.length) * 100;
        document.getElementById('progressFill').style.width = progress + '%';

        // Reset feedback
        const feedback = document.getElementById('matcherFeedback');
        feedback.classList.remove('show', 'correct', 'incorrect');
        feedback.textContent = '';

        // Reset buttons
        document.getElementById('skipBtn').style.display = 'inline-block';
        document.getElementById('showAnswerBtn').style.display = 'inline-block';
        document.getElementById('nextBtn').style.display = 'none';
    }

    generateOptions(concept, conceptsToUse) {
        const options = [concept.definition];
        const otherConcepts = conceptsToUse.filter(c => c.id !== concept.id);

        while (options.length < 4 && otherConcepts.length > 0) {
            const randomIndex = Math.floor(Math.random() * otherConcepts.length);
            options.push(otherConcepts[randomIndex].definition);
            otherConcepts.splice(randomIndex, 1);
        }

        return options.sort(() => Math.random() - 0.5);
    }

    displayOptions(options, concept) {
        const container = document.getElementById('matcherOptions');
        container.innerHTML = '';

        options.forEach((option, index) => {
            const btn = document.createElement('button');
            btn.className = 'option-btn';
            btn.textContent = option;
            btn.addEventListener('click', () => this.selectOption(option, concept, btn));
            container.appendChild(btn);
        });
    }

    selectOption(option, concept, btn) {
        if (this.answered) return;

        this.answered = true;
        this.selectedOption = option;
        const isCorrect = option === concept.definition;

        // Update stats
        if (isCorrect) {
            this.stats.correct++;
        }
        this.stats.total++;

        // Show feedback
        const feedback = document.getElementById('matcherFeedback');
        feedback.classList.add('show', isCorrect ? 'correct' : 'incorrect');
        feedback.textContent = isCorrect 
            ? '✓ Correct! Well done!' 
            : `✗ Incorrect. The correct answer is: "${concept.definition}"`;

        // Highlight buttons
        document.querySelectorAll('.option-btn').forEach(b => {
            if (b.textContent === concept.definition) {
                b.classList.add('correct');
            } else if (b === btn && !isCorrect) {
                b.classList.add('incorrect');
            }
            b.disabled = true;
        });

        // Show next button
        document.getElementById('skipBtn').style.display = 'none';
        document.getElementById('showAnswerBtn').style.display = 'none';
        document.getElementById('nextBtn').style.display = 'inline-block';

        this.updateStats();
    }

    showAnswer() {
        const conceptsToUse = this.practiceMode === 'weak-points' 
            ? this.concepts.filter(c => this.weakPoints.has(c.id))
            : this.concepts;
        const concept = conceptsToUse[this.currentIndex];

        const feedback = document.getElementById('matcherFeedback');
        feedback.classList.add('show', 'correct');
        feedback.textContent = `The correct answer is: "${concept.definition}"`;

        document.querySelectorAll('.option-btn').forEach(btn => {
            if (btn.textContent === concept.definition) {
                btn.classList.add('correct');
            }
            btn.disabled = true;
        });

        document.getElementById('skipBtn').style.display = 'none';
        document.getElementById('showAnswerBtn').style.display = 'none';
        document.getElementById('nextBtn').style.display = 'inline-block';

        this.answered = true;
    }

    skip() {
        this.stats.skipped++;
        this.nextConcept();
    }

    nextConcept() {
        const conceptsToUse = this.practiceMode === 'weak-points' 
            ? this.concepts.filter(c => this.weakPoints.has(c.id))
            : this.concepts;
        
        this.currentIndex++;
        this.displayConcept(conceptsToUse);
    }

    showResults(conceptsToUse) {
        const accuracy = this.stats.total > 0 
            ? Math.round((this.stats.correct / this.stats.total) * 100) 
            : 0;

        const message = `
            🎉 Session Complete!
            
            Correct: ${this.stats.correct}/${this.stats.total}
            Accuracy: ${accuracy}%
            Skipped: ${this.stats.skipped}
            
            Great job! Keep practicing to improve your score.
        `;

        alert(message);
        this.stats = { correct: 0, skipped: 0, total: 0 };
        this.startMatcher();
    }

    updateStats() {
        document.getElementById('correctCount').textContent = this.stats.correct;
        document.getElementById('skippedCount').textContent = this.stats.skipped;
        
        const accuracy = this.stats.total > 0 
            ? Math.round((this.stats.correct / this.stats.total) * 100) 
            : 0;
        document.getElementById('accuracy').textContent = accuracy + '%';
    }

    markWeakPoint(conceptId) {
        if (this.weakPoints.has(conceptId)) {
            this.weakPoints.delete(conceptId);
        } else {
            this.weakPoints.add(conceptId);
        }
        this.saveWeakPoints();
        this.displayBrowse();
    }

    saveWeakPoints() {
        localStorage.setItem('weakPoints', JSON.stringify(Array.from(this.weakPoints)));
    }

    loadWeakPoints() {
        const saved = localStorage.getItem('weakPoints');
        if (saved) {
            this.weakPoints = new Set(JSON.parse(saved));
        }
    }

    displayWeakPoints() {
        const container = document.getElementById('weakPointsList');
        const weakPointConcepts = this.concepts.filter(c => this.weakPoints.has(c.id));

        if (weakPointConcepts.length === 0) {
            container.innerHTML = '<p class="empty-state">No weak points marked yet. Start marking concepts in Browse All mode!</p>';
            document.getElementById('clearWeakPointsBtn').style.display = 'none';
            document.getElementById('practiceWeakPointsBtn').style.display = 'none';
            return;
        }

        container.innerHTML = weakPointConcepts.map(concept => `
            <div class="weak-point-item">
                <div class="weak-point-term">${concept.term}</div>
                <div class="weak-point-definition">${concept.definition}</div>
                <button class="weak-point-remove" onclick="app.markWeakPoint(${concept.id})">Remove</button>
            </div>
        `).join('');

        document.getElementById('clearWeakPointsBtn').style.display = 'inline-block';
        document.getElementById('practiceWeakPointsBtn').style.display = 'inline-block';
    }

    clearAllWeakPoints() {
        if (confirm('Are you sure you want to clear all weak points?')) {
            this.weakPoints.clear();
            this.saveWeakPoints();
            this.displayWeakPoints();
        }
    }

    practiceWeakPoints() {
        if (this.weakPoints.size === 0) {
            alert('No weak points to practice');
            return;
        }
        this.practiceMode = 'weak-points';
        this.switchMode('matcher');
    }

    displayBrowse() {
        const container = document.getElementById('browseList');
        container.innerHTML = this.concepts.map(concept => `
            <div class="concept-item">
                <div class="concept-item-header">
                    <div class="concept-item-term">${concept.term}</div>
                    <button class="concept-item-mark-btn ${this.weakPoints.has(concept.id) ? 'marked' : ''}" 
                            onclick="app.markWeakPoint(${concept.id})">
                        ${this.weakPoints.has(concept.id) ? '⭐ Marked' : '☆ Mark'}
                    </button>
                </div>
                <div class="concept-item-definition">${concept.definition}</div>
            </div>
        `).join('');
    }

    filterConcepts(query) {
        const container = document.getElementById('browseList');
        const filtered = this.concepts.filter(concept =>
            concept.term.toLowerCase().includes(query.toLowerCase()) ||
            concept.definition.toLowerCase().includes(query.toLowerCase())
        );

        container.innerHTML = filtered.map(concept => `
            <div class="concept-item">
                <div class="concept-item-header">
                    <div class="concept-item-term">${concept.term}</div>
                    <button class="concept-item-mark-btn ${this.weakPoints.has(concept.id) ? 'marked' : ''}" 
                            onclick="app.markWeakPoint(${concept.id})">
                        ${this.weakPoints.has(concept.id) ? '⭐ Marked' : '☆ Mark'}
                    </button>
                </div>
                <div class="concept-item-definition">${concept.definition}</div>
            </div>
        `).join('');
    }
}

// Initialize app when DOM is ready
let app;
document.addEventListener('DOMContentLoaded', () => {
    app = new StudyApp();
});
