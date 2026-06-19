// js/login.js
import { db, auth } from './firebase-init.js';
import { signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('loginForm');
    const errorMessage = document.getElementById('error-message');
    const loginBtn = loginForm.querySelector('.login-btn');

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;

        // Disable button and show loading state
        loginBtn.disabled = true;
        loginBtn.textContent = 'Logging in...';
        errorMessage.style.display = 'none';

        try {
            // Use Firebase Authentication to sign in
            const userCredential = await signInWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;

            console.log('Login Successful');
            
            // Store user session
            sessionStorage.setItem('userEmail', user.email);
            sessionStorage.setItem('userId', user.uid);
            sessionStorage.setItem('isAuthenticated', 'true');

            // Optionally fetch additional user data from Firestore if stored
            try {
                const userDocRef = doc(db, 'users', user.uid);
                const userDoc = await getDoc(userDocRef);
                if (userDoc.exists()) {
                    const userData = userDoc.data();
                    // Store additional user data if needed
                    sessionStorage.setItem('userName', userData.name || '');
                    sessionStorage.setItem('userRole', userData.role || 'admin');
                }
            } catch (firestoreError) {
                console.log('No additional user data in Firestore, continuing...');
            }

            // Redirect to dashboard
            window.location.href = 'dashboard.html';

        } catch (error) {
            console.error('Login error:', error);
            
            // Handle specific Firebase Auth errors
            let errorMsg = 'Invalid email or password';
            if (error.code === 'auth/user-not-found') {
                errorMsg = 'No account found with this email';
            } else if (error.code === 'auth/wrong-password') {
                errorMsg = 'Incorrect password';
            } else if (error.code === 'auth/invalid-email') {
                errorMsg = 'Invalid email format';
            } else if (error.code === 'auth/too-many-requests') {
                errorMsg = 'Too many attempts. Please try again later';
            }
            
            errorMessage.textContent = errorMsg;
            errorMessage.style.display = 'block';
            loginBtn.disabled = false;
            loginBtn.textContent = 'Log In';
        }
    });
});