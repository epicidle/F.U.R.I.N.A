// Import the functions you need from the SDKs you need
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// Your web app's Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyAodgkYKueGj58ak-v8qHRIWoB0xODYAec",
    authDomain: "project-furina-260c0.firebaseapp.com",
    projectId: "project-furina-260c0",
    storageBucket: "project-furina-260c0.firebasestorage.app",
    messagingSenderId: "549142242792",
    appId: "1:549142242792:web:0d140fdc3b7959e5ce305d",
    measurementId: "G-QPK31JH20V"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
// Initialize Cloud Firestore and get a reference to the service
const db = getFirestore(app);
// Initialize Firebase Authentication
const auth = getAuth(app);

// Export instances to be used in other files
export { db, auth };