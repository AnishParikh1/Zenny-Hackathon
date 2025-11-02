import React, { useState, useEffect, useMemo } from 'react';

// --- Firebase Imports ---
// Make sure to run: npm install firebase
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  setDoc, 
  onSnapshot, 
  collection, 
  addDoc, 
  query,
  setLogLevel
} from 'firebase/firestore';

// --- Firebase Configuration ---
// 1. Go to https://console.firebase.google.com/
// 2. Create a new project.
// 3. Go to Project Settings > General.
// 4. Under "Your apps", click the Web icon (</>).
// 5. Register the app (nickname: 'zenny') and copy the config object here.
const firebaseConfig = {
  apiKey: "AIzaSyC0B7YwCtCiAaiDpCgbf8CO2O2TnHLa5S0",
  authDomain: "zenny-a953a.firebaseapp.com",
  projectId: "zenny-a953a",
  storageBucket: "zenny-a953a.firebasestorage.app",
  messagingSenderId: "627105778323",
  appId: "1:627105778323:web:502d29991c9dd96ce09b66",
  measurementId: "G-9E50Y0ER5B"
};

// --- App & Firebase Initialization ---
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
// Enable Firestore logging for debugging
setLogLevel('Debug');

// Get the app ID from the environment (provided by Canvas)
const appId = typeof __app_id !== 'undefined' ? __app_id : 'zenny-hackathon-default';

/**
 * A helper function to get today's date as a YYYY-MM-DD string.
 * This is crucial for storing daily expenses separately.
 */
function getTodayDocId() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0'); // Months are 0-indexed
  const dd = String(today.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}


// --- Main App Component ---
function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [userId, setUserId] = useState(null);
  const [settings, setSettings] = useState(null); // User's income, bills, goals
  const [todaysWants, setTodaysWants] = useState([]); // List of { name, amount }

  // --- 1. Authentication Effect ---
  // On app load, sign the user in anonymously.
  // This is per the plan to avoid a complex login system.
  useEffect(() => {
    signInAnonymously(auth).catch((error) => {
      console.error("Anonymous sign-in failed:", error);
    });

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        console.log("User signed in with UID:", user.uid);
        setUserId(user.uid);
      } else {
        setUserId(null);
      }
    });

    return () => unsubscribe();
  }, []);

  // --- 2. Data Loading Effects ---
  // This effect listens for the user's settings once we have a userId.
  useEffect(() => {
    if (!userId) return; // Don't run if user is not signed in

    // Path for private user data
    const settingsDocRef = doc(db, 'artifacts', appId, 'users', userId, 'config', 'settings');

    const unsubscribe = onSnapshot(settingsDocRef, (docSnap) => {
      if (docSnap.exists()) {
        console.log("Loaded settings:", docSnap.data());
        setSettings(docSnap.data());
      } else {
        console.log("No settings found. User needs setup.");
        setSettings(null); // Explicitly set to null to trigger setup
      }
      setIsLoading(false);
    }, (error) => {
      console.error("Error listening to settings:", error);
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, [userId]); // Re-run if userId changes

  // This effect listens for *today's* "want" expenses.
  useEffect(() => {
    if (!userId) return; // Wait for user

    const todayId = getTodayDocId();
    // Path to a subcollection for today's expenses
    const wantsCollectionRef = collection(db, 'artifacts', appId, 'users', userId, 'dailyExpenses', todayId, 'wants');
    const q = query(wantsCollectionRef);

    const unsubscribe = onSnapshot(q, (querySnapshot) => {
      const wants = [];
      querySnapshot.forEach((doc) => {
        wants.push({ id: doc.id, ...doc.data() });
      });
      console.log("Loaded today's wants:", wants);
      setTodaysWants(wants);
    }, (error) => {
      console.error("Error listening to wants:", error);
    });

    return () => unsubscribe();
  }, [userId]); // Re-run if userId changes

  // --- 3. Data Saving Functions ---
  const handleSaveSettings = async (formData) => {
    if (!userId) return;
    
    // Ensure data is numeric
    const newSettings = {
      monthlyIncome: Number(formData.monthlyIncome) || 0,
      monthlyBills: Number(formData.monthlyBills) || 0,
      monthlyGoal: Number(formData.monthlyGoal) || 0,
    };

    try {
      // Per hackathon plan, we use a hard-coded doc ID for simplicity
      const settingsDocRef = doc(db, 'artifacts', appId, 'users', userId, 'config', 'settings');
      await setDoc(settingsDocRef, newSettings);
      console.log("Settings saved!");
      setSettings(newSettings); // Optimistically update state
    } catch (error) {
      console.error("Error saving settings:", error);
    }
  };

  const handleLogWant = async (wantData) => {
    if (!userId) return;

    const newWant = {
      name: wantData.name || 'Expense',
      amount: Number(wantData.amount) || 0,
      timestamp: new Date()
    };

    try {
      const todayId = getTodayDocId();
      const wantsCollectionRef = collection(db, 'artifacts', appId, 'users', userId, 'dailyExpenses', todayId, 'wants');
      await addDoc(wantsCollectionRef, newWant);
      console.log("Logged 'want' expense!");
      // No need to optimistically update state, onSnapshot will catch it
    } catch (error) {
      console.error("Error logging want:", error);
    }
  };

  // --- 4. Calculations (Memoized for performance) ---
  const dailyBudget = useMemo(() => {
    if (!settings) return 0;
    const { monthlyIncome, monthlyBills, monthlyGoal } = settings;
    // This is the core calculation from the hackathon plan
    return (monthlyIncome - monthlyBills - monthlyGoal) / 30;
  }, [settings]);

  const totalWantsToday = useMemo(() => {
    return todaysWants.reduce((total, want) => total + want.amount, 0);
  }, [todaysWants]);

  const safeToSpend = useMemo(() => {
    return dailyBudget - totalWantsToday;
  }, [dailyBudget, totalWantsToday]);

  // --- 5. UI Rendering ---
  if (isLoading) {
    return (
      <div className="w-full min-h-screen flex items-center justify-center bg-gray-100">
        <h1 className="text-2xl font-bold text-gray-700">Loading Zenny...</h1>
      </div>
    );
  }

  // If we're not loading AND we have no settings, show the setup form.
  // Otherwise, show the dashboard!
  return (
    <div className="antialiased text-gray-900 bg-gray-100 min-h-screen">
      <Header />
      <div className="container mx-auto max-w-lg p-4">
        {!settings ? (
          <SetupForm onSave={handleSaveSettings} />
        ) : (
          <Dashboard
            safeToSpend={safeToSpend}
            dailyBudget={dailyBudget}
            todaysWants={todaysWants}
            onLogWant={handleLogWant}
            // Pass settings to dashboard to show user their config
            settings={settings}
          />
        )}
      </div>
    </div>
  );
}

// --- UI Components ---

function Header() {
  return (
    <header className="bg-white shadow-md">
      <div className="container mx-auto max-w-lg p-4">
        <h1 className="text-3xl font-bold text-green-600 text-center">
          Zenny
        </h1>
        <p className="text-center text-gray-600">
          Your daily "safe-to-spend" number.
        </p>
      </div>
    </header>
  );
}

function SetupForm({ onSave }) {
  const [formData, setFormData] = useState({
    monthlyIncome: '',
    monthlyBills: '',
    monthlyGoal: ''
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(formData);
  };

  return (
    <div className="bg-white p-6 rounded-lg shadow-lg animate-fade-in">
      <h2 className="text-2xl font-bold mb-4 text-center">Welcome!</h2>
      <p className="text-center text-gray-600 mb-6">
        Let's find your "safe-to-spend" number. Enter your monthly totals just once.
      </p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormInput
          label="Monthly Take-Home Pay"
          name="monthlyIncome"
          type="number"
          placeholder="e.g., 3000"
          value={formData.monthlyIncome}
          onChange={handleChange}
        />
        <FormInput
          label="Fixed Monthly Bills"
          name="monthlyBills"
          type="number"
          placeholder="Rent, utilities, subscriptions"
          value={formData.monthlyBills}
          onChange={handleChange}
        />
        <FormInput
          label="Monthly Savings Goal"
          name="monthlyGoal"
          type="number"
          placeholder="e.g., 100"
          value={formData.monthlyGoal}
          onChange={handleChange}
        />
        <button
          type="submit"
          className="w-full bg-green-600 text-white font-bold py-3 px-4 rounded-lg hover:bg-green-700 transition-colors"
        >
          Calculate & Save
        </button>
      </form>
    </div>
  );
}

function Dashboard({ safeToSpend, dailyBudget, todaysWants, onLogWant, settings }) {
  const [showLogForm, setShowLogForm] = useState(false);
  const [wantName, setWantName] = useState('');
  const [wantAmount, setWantAmount] = useState('');

  const handleLogSubmit = (e) => {
    e.preventDefault();
    if (!wantAmount) return; // Don't log empty amounts
    onLogWant({ name: wantName, amount: wantAmount });
    // Reset form
    setWantName('');
    setWantAmount('');
    setShowLogForm(false);
  };

  const percentLeft = (safeToSpend / dailyBudget) * 100;
  let bgColor = 'bg-green-500'; // Default green
  if (percentLeft < 25) bgColor = 'bg-yellow-500';
  if (percentLeft <= 0) bgColor = 'bg-red-500';

  return (
    <div className="space-y-6 animate-fade-in">
      {/* 1. The "Safe-to-Spend" Card */}
      <div className="bg-white p-6 rounded-lg shadow-lg text-center">
        <h3 className="text-lg font-medium text-gray-600">
          Safe to Spend Today
        </h3>
        <p className={`text-6xl font-bold my-2 ${safeToSpend < 0 ? 'text-red-600' : 'text-green-600'}`}>
          ${safeToSpend.toFixed(2)}
        </p>
        {/* Progress Bar */}
        <div className="w-full bg-gray-200 rounded-full h-4 mt-4 overflow-hidden">
          <div
            className={`h-4 rounded-full ${bgColor} transition-all duration-500`}
            style={{ width: `${safeToSpend > 0 ? percentLeft : 0}%` }}
          ></div>
        </div>
        <p className="text-sm text-gray-500 mt-2">
          You started with ${dailyBudget.toFixed(2)} for today.
        </p>
      </div>

      {/* 2. The "Log a Want" Form */}
      <div className="bg-white p-6 rounded-lg shadow-lg">
        {!showLogForm ? (
          <button
            onClick={() => setShowLogForm(true)}
            className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg hover:bg-blue-700 transition-colors"
          >
            Log a 'Want' Purchase
          </button>
        ) : (
          <form onSubmit={handleLogSubmit} className="space-y-3 animate-fade-in">
            <h3 className="text-xl font-bold text-center">Log Purchase</h3>
            <FormInput
              label="Amount"
              name="wantAmount"
              type="number"
              placeholder="e.g., 5.50"
              value={wantAmount}
              onChange={(e) => setWantAmount(e.target.value)}
              autoFocus
            />
            <FormInput
              label="What was it? (Optional)"
              name="wantName"
              type="text"
              placeholder="e.g., Coffee"
              value={wantName}
              onChange={(e) => setWantName(e.target.value)}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowLogForm(false)}
                className="w-1/2 bg-gray-300 text-gray-800 font-bold py-2 px-4 rounded-lg hover:bg-gray-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-1/2 bg-blue-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-blue-700"
              >
                Log
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 3. Today's "Wants" List (Stretch Goal) */}
      {todaysWants.length > 0 && (
        <div className="bg-white p-6 rounded-lg shadow-lg animate-fade-in">
          <h3 className="text-xl font-bold mb-4">Today's 'Wants'</h3>
          <ul className="space-y-2">
            {todaysWants.map((want) => (
              <li key={want.id} className="flex justify-between items-center">
                <span className="text-gray-700">{want.name}</span>
                <span className="font-medium text-red-600">
                  -${want.amount.toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 4. Settings Summary (for demo/debugging) */}
      <div className="bg-gray-800 text-gray-300 p-4 rounded-lg shadow-lg text-sm font-mono">
        <p className="text-white font-bold mb-2">My Config:</p>
        <p>Income: ${settings.monthlyIncome}</p>
        <p>Bills: -${settings.monthlyBills}</p>
        <p>Goal: -${settings.monthlyGoal}</p>
        <p className="border-t border-gray-600 mt-2 pt-2">
          = Daily Budget: ${dailyBudget.toFixed(2)}
        </p>
      </div>
    </div>
  );
}

// A reusable Form Input component
function FormInput({ label, name, type, placeholder, value, onChange, autoFocus = false }) {
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium text-gray-700">
        {label}
      </label>
      <input
        type={type}
        name={name}
        id={name}
        className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-green-500 focus:border-green-500 sm:text-sm"
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        autoFocus={autoFocus}
        step={type === 'number' ? '0.01' : undefined}
      />
    </div>
  );
}

export default App;
