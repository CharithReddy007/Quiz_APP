// DOM Elements
const homeView = document.getElementById('homeView');
const quizView = document.getElementById('quizView');
const resultsView = document.getElementById('resultsView');
const historyModal = document.getElementById('historyModal');
const loadingView = document.getElementById('loadingView');
const loadingText = document.getElementById('loadingText');

const fileInput = document.getElementById('fileInput');
const fileUploadFeedback = document.getElementById('fileUploadFeedback');
const startButton = document.getElementById('startButton');
const viewHistoryButton = document.getElementById('viewHistoryButton');

const progressIndicator = document.getElementById('progressIndicator');
const timerDisplay = document.getElementById('timerDisplay');
const progressBar = document.getElementById('progressBar');
const questionText = document.getElementById('questionText');
const answerOptions = document.getElementById('answerOptions');
const previousButton = document.getElementById('previousButton');
const nextButton = document.getElementById('nextButton');

const finalScore = document.getElementById('finalScore');
const finalPercentage = document.getElementById('finalPercentage');
const retryButton = document.getElementById('retryButton');
const reviewContainer = document.getElementById('reviewContainer');

const closeHistoryButton = document.getElementById('closeHistoryButton');
const historyListContainer = document.getElementById('historyListContainer');
const clearHistoryButton = document.getElementById('clearHistoryButton');

// App State
let allQuestions = [];
let currentQuestionIndex = 0;
let userAnswers = [];
let score = 0;
let timer;
let timeLeft = 0;
let quizTitle = "Quiz";

// --- Loading Indicators ---
function showLoading(message) {
    loadingText.textContent = message;
    loadingView.style.display = 'flex';
    fileUploadFeedback.textContent = '';
    startButton.disabled = true;
}

function hideLoading() {
    loadingView.style.display = 'none';
}

// --- File Handling ---

fileInput.addEventListener('change', handleFileUpload);

function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) {
        fileUploadFeedback.textContent = 'No file selected.';
        return;
    }

    // Reset
    fileUploadFeedback.textContent = '';
    startButton.disabled = true;

    if (file.type === 'application/pdf') {
        processPdfFile(file);
    } else {
        setFeedback('Unsupported file type. Please upload a .pdf file.', false);
    }
}

async function processPdfFile(file) {
    showLoading('Reading PDF notes...');
    try {
        const pdfText = await extractTextFromPdf(file);
        if (pdfText.trim().length < 100) {
            hideLoading();
            setFeedback('PDF seems to be empty or too short to generate a quiz.', false);
            return;
        }
        
        showLoading('Generating quiz with AI...');
        const quizData = await generateQuizWithGemini(pdfText);
        loadQuizData(quizData);

    } catch (error) {
        console.error('Error processing PDF:', error);
        hideLoading();
        setFeedback(`Error: ${error.message}`, false);
    }
}

function extractTextFromPdf(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const pdf = await pdfjsLib.getDocument(data).promise;
                let allText = '';
                for (let i = 1; i <= pdf.numPages; i++) {
                    const page = await pdf.getPage(i);
                    const textContent = await page.getTextContent();
                    allText += textContent.items.map(item => item.str).join(' ') + '\n';
                }
                resolve(allText);
            } catch (error) {
                reject(error);
            }
        };
        reader.onerror = reject;
        reader.readAsArrayBuffer(file);
    });
}

// --- AI Quiz Generation ---

async function generateQuizWithGemini(text) {
    const apiKey = "";
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`;

    const systemPrompt = `You are a helpful assistant that creates quizzes. Generate a quiz from the provided text.
The quiz must have 10 questions.
You MUST respond with ONLY a valid JSON object in the following format:
{
  "title": "Quiz Title",
  "timeLimit": 600,
  "questions": [
    {
      "type": "mcq",
      "question": "Question text here...",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "answer": 0
    },
    {
      "type": "tf",
      "question": "True or false question...",
      "options": ["True", "False"],
      "answer": 1
    }
  ]
}
Ensure the 'answer' is the 0-based index of the correct option in the 'options' array.
Ensure all question types are 'mcq' (multiple choice) or 'tf' (true/false).
Do not include any text before or after the JSON object.`;

    const payload = {
        contents: [{ parts: [{ text: text }] }],
        systemInstruction: {
            parts: [{ text: systemPrompt }]
        },
    };

    const response = await retryWithBackoff(async () => {
        return await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    });

    if (!response.ok) {
        throw new Error(`AI API Error: ${response.statusText}`);
    }

    const result = await response.json();
    const candidate = result.candidates?.[0];
    
    if (!candidate || !candidate.content?.parts?.[0]?.text) {
        throw new Error('Invalid response from AI. Could not generate quiz.');
    }

    const jsonText = extractJson(candidate.content.parts[0].text);
    return JSON.parse(jsonText);
}

function extractJson(text) {
    // Find the first '{' and the last '}'
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
        throw new Error('AI did not return valid JSON.');
    }
    return text.substring(firstBrace, lastBrace + 1);
}

// Exponential backoff retry
async function retryWithBackoff(fn, retries = 3, delay = 1000) {
    try {
        const res = await fn();
        if (!res.ok && (res.status === 429 || res.status >= 500)) {
            // Not logging to console, just retrying
            if (retries > 0) {
                await new Promise(resolve => setTimeout(resolve, delay));
                return retryWithBackoff(fn, retries - 1, delay * 2);
            } else {
                throw new Error(`API rate limit or server error after retries.`);
            }
        }
        return res;
    } catch (e) {
        if (retries > 0) {
            await new Promise(resolve => setTimeout(resolve, delay));
            return retryWithBackoff(fn, retries - 1, delay * 2);
        } else {
            throw e;
        }
    }
}

// --- Quiz Setup ---

function loadQuizData(quizData) {
    hideLoading();
    if (validateQuizData(quizData)) {
        allQuestions = quizData.questions;
        timeLeft = quizData.timeLimit || 300; // Default to 5 mins
        quizTitle = quizData.title || `Quiz (${allQuestions.length} Qs)`;
        userAnswers = new Array(allQuestions.length).fill(null);
        
        setFeedback(`Successfully loaded "${quizTitle}". Ready to start.`, true);
        startButton.disabled = false;
    } else {
        throw new Error('Invalid quiz file format.');
    }
}

function setFeedback(message, isSuccess) {
    fileUploadFeedback.textContent = message;
    fileUploadFeedback.className = isSuccess 
        ? 'text-center mb-4 text-green-600 font-medium' 
        : 'text-center mb-4 text-red-600 font-medium';
}

function validateQuizData(data) {
    return data && typeof data.timeLimit === 'number' && Array.isArray(data.questions) && data.questions.length > 0;
}

// --- View Management ---

function showView(viewId) {
    homeView.classList.add('hidden');
    quizView.classList.add('hidden');
    resultsView.classList.add('hidden');
    
    document.getElementById(viewId).classList.remove('hidden');
}

// --- Quiz Logic ---

startButton.addEventListener('click', startQuiz);
previousButton.addEventListener('click', previousQuestion);
nextButton.addEventListener('click', nextQuestion);
retryButton.addEventListener('click', () => {
    showView('homeView');
    // Reset file input for potential re-upload of same file
    fileInput.value = '';
    fileUploadFeedback.textContent = '';
    startButton.disabled = true;
});

function startQuiz() {
    currentQuestionIndex = 0;
    score = 0;
    userAnswers.fill(null);
    showView('quizView');
    showQuestion();
    startTimer();
}

function showQuestion() {
    const question = allQuestions[currentQuestionIndex];
    
    // Update progress
    progressIndicator.textContent = `Question ${currentQuestionIndex + 1} / ${allQuestions.length}`;
    progressBar.style.width = `${((currentQuestionIndex + 1) / allQuestions.length) * 100}%`;
    
    // Update question
    questionText.textContent = question.question;

    // Clear and build answer options
    answerOptions.innerHTML = '';
    question.options.forEach((option, index) => {
        const optionButton = document.createElement('button');
        optionButton.className = 'block w-full text-left p-4 border border-gray-300 rounded-lg hover:bg-gray-100 transition-colors text-gray-800';
        optionButton.textContent = option;
        optionButton.dataset.index = index;
        
        // Re-select if user answered previously
        if (userAnswers[currentQuestionIndex] === index) {
            optionButton.classList.add('selected-answer');
        }

        optionButton.addEventListener('click', () => selectAnswer(index));
        answerOptions.appendChild(optionButton);
    });

    // Update next button text
    if (currentQuestionIndex === allQuestions.length - 1) {
        nextButton.textContent = 'Submit Quiz';
    } else {
        nextButton.textContent = 'Next';
    }

    // Enable/disable previous button
    previousButton.disabled = (currentQuestionIndex === 0);
}

function selectAnswer(index) {
    userAnswers[currentQuestionIndex] = index;
    
    // Update visual selection
    document.querySelectorAll('#answerOptions button').forEach(btn => {
        btn.classList.remove('selected-answer');
        if (parseInt(btn.dataset.index) === index) {
            btn.classList.add('selected-answer');
        }
    });
}

function previousQuestion() {
    if (currentQuestionIndex > 0) {
        currentQuestionIndex--;
        showQuestion();
    }
}

function nextQuestion() {
    if (currentQuestionIndex < allQuestions.length - 1) {
        currentQuestionIndex++;
        showQuestion();
    } else {
        endQuiz();
    }
}

function endQuiz() {
    stopTimer();
    calculateScore();
    saveScore();
    displayResults();
    showView('resultsView');
}

// --- Timer Logic ---

function startTimer() {
    updateTimerDisplay();
    timer = setInterval(() => {
        timeLeft--;
        updateTimerDisplay();
        if (timeLeft <= 0) {
            endQuiz();
        }
    }, 1000);
}

function stopTimer() {
    clearInterval(timer);
}

function updateTimerDisplay() {
    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;
    timerDisplay.textContent = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

// --- Scoring and Results ---

function calculateScore() {
    score = 0;
    allQuestions.forEach((q, index) => {
        if (userAnswers[index] === q.answer) {
            score++;
        }
    });
}

function displayResults() {
    finalScore.textContent = `${score} / ${allQuestions.length}`;
    const percentage = allQuestions.length > 0 ? (score / allQuestions.length) * 100 : 0;
    finalPercentage.textContent = `${percentage.toFixed(0)}%`;

    // Display review
    reviewContainer.innerHTML = '';
    allQuestions.forEach((q, index) => {
        const userAnsIndex = userAnswers[index];
        const correctAnsIndex = q.answer;

        let reviewHtml = `
            <div class="border border-gray-200 p-4 rounded-lg">
                <p class="font-semibold mb-3">${index + 1}. ${q.question}</p>
                <div class="space-y-2">
        `;

        q.options.forEach((option, optIndex) => {
            let classes = 'block p-3 rounded-md ';
            if (optIndex === correctAnsIndex) {
                classes += 'correct-answer'; // Always show correct
            } else if (optIndex === userAnsIndex && userAnsIndex !== correctAnsIndex) {
                classes += 'incorrect-answer'; // Show user's wrong answer
            } else {
                classes += 'bg-gray-50';
            }
            reviewHtml += `<div class="${classes}">${option}</div>`;
        });

        reviewHtml += `</div></div>`;
        reviewContainer.innerHTML += reviewHtml;
    });
}

// --- LocalStorage History ---

function getScores() {
    return JSON.parse(localStorage.getItem('quizScores')) || [];
}

function saveScore() {
    const scores = getScores();
    const newScore = {
        title: quizTitle,
        score: score,
        total: allQuestions.length,
        percentage: allQuestions.length > 0 ? (score / allQuestions.length) * 100 : 0,
        date: new Date().toISOString()
    };
    scores.push(newScore);
    localStorage.setItem('quizScores', JSON.stringify(scores));
}

viewHistoryButton.addEventListener('click', showHistory);
closeHistoryButton.addEventListener('click', () => historyModal.classList.add('hidden'));
clearHistoryButton.addEventListener('click', clearHistory);

function showHistory() {
    const scores = getScores();
    historyListContainer.innerHTML = '';

    if (scores.length === 0) {
        historyListContainer.innerHTML = '<p class="text-gray-500 text-center">No scores saved yet.</p>';
    } else {
        // Show most recent first
        scores.reverse().forEach(score => {
            const scoreElement = document.createElement('div');
            scoreElement.className = 'p-4 border rounded-lg bg-gray-50';
            scoreElement.innerHTML = `
                <div class="flex justify-between items-center">
                    <div>
                        <h4 class="font-semibold text-gray-800">${score.title}</h4>
                        <p class="text-sm text-gray-500">${new Date(score.date).toLocaleString()}</p>
                    </div>
                    <div class="text-right">
                        <span class="font-bold text-lg text-blue-700">${score.score} / ${score.total}</span>
                        <span class="text-gray-600"> (${score.percentage.toFixed(0)}%)</span>
                    </div>
                </div>
            `;
            historyListContainer.appendChild(scoreElement);
        });
    }
    historyModal.classList.remove('hidden');
}

function clearHistory() {
    // Re-implementing confirm with a simple custom modal to avoid browser blocking
    if (window.confirm('Are you sure you want to clear all score history? This cannot be undone.')) {
        localStorage.removeItem('quizScores');
        showHistory(); // Refresh the (now empty) list
    }
}