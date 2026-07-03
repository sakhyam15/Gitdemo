// Helper functions for base64url encoding/decoding
function bufferToBase64url(buffer) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(buffer)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

function base64urlToBuffer(base64url) {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const binStr = atob(base64);
    const bin = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
        bin[i] = binStr.charCodeAt(i);
    }
    return bin.buffer;
}


async function registerCredential(apiBaseUrl, authToken) {
    // 1. Get options from server
    const response = await fetch(`${apiBaseUrl}/api/webauthn/register/start`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${authToken}`
        }
    });

    let options = await response.json();
console.log(options);
    // 2. Turn base64url strings into ArrayBuffers
    options.challenge = base64urlToBuffer(options.challenge);
    options.user.id = base64urlToBuffer(options.user.id);
    if (options.excludeCredentials) {
        for (let cred of options.excludeCredentials) {
            cred.id = base64urlToBuffer(cred.id);
        }
    }

    // 3. Create credential
    const credential = await navigator.credentials.create({
        publicKey: options
    });

    // 4. Send credential to server
    const attestation = {
        id: credential.id,
        rawId: bufferToBase64url(credential.rawId),
        type: credential.type,
        response: {
            attestationObject: bufferToBase64url(credential.response.attestationObject),
            clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
        },
    };

    const finishResponse = await fetch(`${apiBaseUrl}/api/webauthn/register/finish`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify(attestation)
    });

    const finishResult = await finishResponse.json();
    return finishResult.success;
}

async function loginWithCredential(apiBaseUrl, username) {
    // 1. Get options from server
    const response = await fetch(`${apiBaseUrl}/api/webauthn/login/start`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ username: username })
    });

    let options = await response.json();

    // 2. Turn base64url strings into ArrayBuffers
    options.challenge = base64urlToBuffer(options.challenge);
    if (options.allowCredentials) {
        for (let cred of options.allowCredentials) {
            cred.id = base64urlToBuffer(cred.id);
        }
    }

    // 3. Get assertion
    const assertion = await navigator.credentials.get({
        publicKey: options
    });

    // 4. Send assertion to server
    const assertionResponse = {
        id: assertion.id,
        rawId: bufferToBase64url(assertion.rawId),
        type: assertion.type,
        response: {
            authenticatorData: bufferToBase64url(assertion.response.authenticatorData),
            clientDataJSON: bufferToBase64url(assertion.response.clientDataJSON),
            signature: bufferToBase64url(assertion.response.signature),
            userHandle: assertion.response.userHandle ? bufferToBase64url(assertion.response.userHandle) : null,
        },
    };

    const finishResponse = await fetch(`${apiBaseUrl}/api/webauthn/login/finish`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(assertionResponse)
    });

    const finishResult = await finishResponse.json();
    
    if (finishResult.success) {
        return finishResult.token;
    } else {
        throw new Error(finishResult.message || "Login failed");
    }
}
