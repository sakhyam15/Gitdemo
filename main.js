// =============================
// CONFIG + GLOBALS
// =============================

const params = new URLSearchParams(location.search);
const shareToken = params.get("ownerCode") || "";

const config = window.ORION_CONFIG || {};
const apiBaseUrl = ("https://orionsk-dev-func-gpnoct.azurewebsites.net").replace(/\/$/, "");

let jwtToken = sessionStorage.getItem("orionShareJwt") || null;
let pollingHandle = null;
let loginmode = sessionStorage.getItem("loginmode") || null;
let username = sessionStorage.getItem("username") || null;
let ownerExchangeToken = sessionStorage.getItem(`orionOwnerExchangeToken:${shareToken}`) || null;
let currentPlanInfo = null;
// =============================
// DOM CACHE
// =============================

const UI = {
    status: $("#msg_txt"),
    number: $('.number_user'),
    meta: $("#shareMetaText"),
    verifyBtn: $("#whatsappLogin"),
    // refreshBtn: $("#refreshShareBtn"),
    documents: $("#item_box_list_li"),
    documents_shared_acc: $("#item_box_list_shared_acc"),
    documents_shared_req: $("#item_box_list_shared_req"),

};


// =============================
// UI HELPERS
// =============================

function setStatus(text) {
    UI.status.html(text);
}

function setMeta(text) {
    UI.meta.text(text);
}

function showLoading(text = "Loading...") {
    setStatus(text);
}

function showError(text) {
    setStatus(text);
}


// =============================
// API HELPER
// =============================

function api(path, options = {}) {
    return $.ajax({
        url: apiBaseUrl + path,
        method: options.method || "GET",
        headers: options.headers || {},
        data: options.data ? JSON.stringify(options.data) : null,
        contentType: "application/json; charset=utf-8",
    });
}


// =============================
// SESSION START
// =============================
function formatBytes(bytes) {
    if (!bytes) return "0 B";
    const sizes = ["B", "KB", "MB", "GB"];
    let i = 0;
    while (bytes >= 1024 && i < sizes.length - 1) {
        bytes /= 1024;
        i++;
    }
    return bytes.toFixed(i === 0 ? 0 : 1) + " " + sizes[i];
}

function normalizeAccessMode(value) {
    return (value || "").toString().replace(/[^a-z]/gi, "").toLowerCase();
}

async function startSession() {

    if (!shareToken) {
        if (jwtToken === null) {
            showError("Invalid browser link");
            $('.btn_homewht').show();
            UI.verifyBtn.hide();
        }
        else {
            $('.username_txt').text(username);
            await loadDocuments();
        }
    }
    else {
        try {
            const payload = await api(`/api/share-auth/start?code=${encodeURIComponent(shareToken)}`);
            if (!payload || !payload.valid) {
                showError("This shared access link is unavailable.Please contact to the owner."); //this owner access link is unavailable.
                $('#loader').hide();
                $('.btn_homewht').show();
                UI.verifyBtn.hide();
                return;
            }


            let rss = await signInWithPasskey();
            if (!rss) {
                const accessMode = normalizeAccessMode(payload.accessMode);
                if (accessMode && accessMode !== "ownervault") {
                    loginmode = 'shared';
                    let recip = payload.recipientName;
                    if (recip != '' && recip != null) {
                        recip = '(' + recip + ')';
                    }
                    else
                        recip = '';
                    sessionStorage.setItem("username", payload.ownerName + ' shared with you' + recip);
                    username = payload.ownerName + ' shared with you' + recip;
                }
                else {
                    loginmode = 'owner';
                    sessionStorage.setItem("username", payload.ownerName);
                    username = payload.ownerName;
                }

                sessionStorage.setItem("loginmode", loginmode);

                if (payload.exchangeToken) {
                    ownerExchangeToken = payload.exchangeToken;
                    sessionStorage.setItem(`orionOwnerExchangeToken:${shareToken}`, ownerExchangeToken);
                }
                UI.verifyBtn.attr("href", payload.waDeepLink || "#");
                UI.verifyBtn.toggle(!!payload.waDeepLink);
                UI.number.text(payload.maskedPhoneNumber || "unknown");
                $('.username_txt').text(username);

                if (payload.status === "verified") {
                    exchangeToken();
                }
                else {
                    jwtToken = null;
                    sessionStorage.setItem("orionShareJwt", null);
                    $('#card_2').show();
                    $('#card_1').hide();
                    $('#loader').hide();
                    //$('#icon_vault').html('<i class="fa-solid fa-vault fa-bounce"  style=" --fa-animation-iteration-count: 2;"></i>');
                    //setStatus("Send WhatsApp verification message");
                    beginPolling();
                }
            }
        }
        catch (e) {
            console.log(e);
            showError("Cannot reach verification API");
            $('.btn_homewht').show();
        }
    }
}


// =============================
// POLLING
// =============================

async function checkStatus() {
    if (jwtToken) return;
    try {

        const res = await api(`/api/share-auth/status?code=${encodeURIComponent(shareToken)}`);

        if (res.status === "verified") {
            stopPolling();
            exchangeToken();
        }

        if (res.status === "expired") {
            stopPolling();
            $('#loader').hide();
            showError("Verification link expired");
            $('.btn_homewht').show();
        }


        if (["expired", "revoked", "exhausted", "blocked"].includes(res.status)) {
            showError(`This owner access link is ${res.status}. Request a fresh Access Vault link from WhatsApp.`);
            $('.btn_homewht').show();
            $('#loader').hide();
            stopPolling();
            return;
        }

    } catch (e) {

        stopPolling();
        showError("Verification check failed");
        $('.btn_homewht').show();
    }

}

async function signInWithPasskey() {
    try {
        const token = await loginWithCredential(apiBaseUrl, null);
        jwtToken = token;
        sessionStorage.setItem("orionShareJwt", jwtToken); 
        await loadDocuments();
        return true;
    } catch (err) {
        console.error(err);
        return false;
        // alert(err.message || "An unknown error occurred.");
    }
}
function beginPolling() {

    stopPolling();
    //console.log('beginPolling');
    pollingHandle = setInterval(checkStatus, 2000);

}

function stopPolling() {
    // console.log('stopPolling');
    if (pollingHandle) {
        clearInterval(pollingHandle);
        pollingHandle = null;
    }

}


// =============================
// TOKEN EXCHANGE
// =============================

async function exchangeToken() {

    try {

        const res = await api("/api/share-auth/exchange", {
            method: "POST",
            data: { code: shareToken, exchangeToken: ownerExchangeToken }
        });


        if (!res?.jwt) {
            showError("Login failed");
            $('.btn_homewht').show();
            return;
        }

        jwtToken = res.jwt;
        sessionStorage.removeItem(`orionOwnerExchangeToken:${shareToken}`);
        sessionStorage.setItem("orionShareJwt", jwtToken);
        const url = new URL(window.location.href);
        url.searchParams.delete("ownerCode");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);

        $('#card_1').hide();
        $('#card_2').hide();  //added to hide the verfication page from the biometric page
        if (getCookieValue('user_cho') == 'no') {
            $('#bio_box_setting').show();
            await loadDocuments();
        }
        else {
            $('#card_2_1').show();
            $('#loader').hide();
        }
 
        //setStatus("Verification successful");


    } catch (e) {
        $('.btn_homewht').show();
        showError("Token exchange failed");

    }

}


// =============================
// LOAD DOCUMENTS
// =============================

async function load_sharedDocuments() {
    if (!jwtToken) {
        showError("No browser token");
        return;
    }
    let sub_path = '/api/share/documents';
    try {
        $('#loader').show();
        const docs_share = await api(sub_path, {
            headers: {
                Authorization: `Bearer ${jwtToken}`
            }
        });
        renderDocuments_share(docs_share || []);
        $('#loader').hide();
    } catch (e) {
        $('#loader').hide();
        showError("Cannot load documents");
    }
}

async function loadDocuments() {
    if (!jwtToken) {
        showError("No browser token");
        return;
    }
    let sub_path = '';
    if (loginmode == 'owner') {
        sub_path = '/api/vault/documents';
        try {
            $('#loader').show();
            const docs = await api(sub_path, {
                headers: {
                    Authorization: `Bearer ${jwtToken}`
                }
            });
            renderDocuments(docs || []);
            $('.ttl_docs').text(docs.length);
            $('#log_box').removeClass('logo').addClass('smlogo');
            $('#card_doc').show();
            $('#card_1').hide();
            $('#card_2_1').hide();
            $('#card_2').hide();
            $('#loader').hide();

            load_sharedDocuments();
            checkPaymentReturn();
        }
        catch (e) {
            $('#loader').hide();
            showError("Cannot load documents");
        }
    }
    else if (loginmode == 'shared') {

        try {

            $('#mydoc_box').hide();
            $('#sharedoc_box').find('i.fa-folder').removeClass('fa-folder').addClass('fa-folder-open');
            $('#card_doc_own_box').hide();
            $('#card_doc_shared_box').show();
            $('#show_setting').hide();
            $('#log_box').removeClass('logo').addClass('smlogo');
            $('#card_doc').show();
            $('#card_1').hide();
            $('#card_2_1').hide();
            $('#card_2').hide();
            load_sharedDocuments();
        }
        catch (e) {
            $('#loader').hide();
            showError("Cannot load documents");
        }
    }
}

async function loadShares() {

    const response = await api("/api/vault/shares", {
        method: "GET",
        headers: {
            Authorization: `Bearer ${jwtToken}`
        }
    });

    renderShares(await response);
}
// async function loadAudit(shareId) {
//     try {
//         const response = await api(`/api/vault/shares/${encodeURIComponent(shareId)}/audit`, {
//             method: "GET",
//             headers: {
//                 Authorization: `Bearer ${jwtToken}`
//             }
//         });
//         let htm = '<table> ';
//         const items = response;
//         for (const item of items) {
//             htm += '<tr><td>' + `${formatDate(item.occurredUtc)} - ${item.eventType} - ${item.details || item.actor}` + '</td></tr>';
//         }
//         htm += '</table>';
//         $('#infopopup .modaltitle').html('Audit Details');
//         $('#infopopup .modalbody').html(htm);
//         $('#infopopup').show();
//     }
//     catch (e) { console.log(e); }
// }



async function loadAudit(shareId) {
    try {
        $('#loader').show();
        const response = await api(`/api/vault/shares/${encodeURIComponent(shareId)}/audit`, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${jwtToken}`
            }
        });
        $('#loader').hide();

        const items = response || [];
        let htm = '';

        if (items.length === 0) {
            htm = '<div style="text-align:center; padding:15px; color:#888;">No audit events found for this share.</div>';
        } else {
            htm = '<table style="width:100%;">';
            for (const item of items) {
                htm += '<tr><td style="padding:6px 4px; border-bottom:1px solid #ddd;">' +
                    `${formatUtcDate(item.occurredUtc)} - ${item.eventType} - ${item.details || item.actor}` +
                    '</td></tr>';
            }
            htm += '</table>';
        }

        $('#infopopup .modaltitle').html('Audit Details');
        $('#infopopup .modalbody').html(htm);
        $('#infopopup').show();
    }
    catch (e) {
        $('#loader').hide();
        console.log('loadAudit error', e);
        $('#infopopup .modaltitle').html('Audit Details');
        $('#infopopup .modalbody').html('<div style="text-align:center; padding:15px; color:#c0392b;">Could not load audit details. Please try again.</div>');
        $('#infopopup').show();
    }
}

async function revokeShare(shareId) {
    try {
        await api(`/api/vault/shares/${encodeURIComponent(shareId)}/revoke`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${jwtToken}`
            }
        });
        await loadShares();
    }
    catch (e) { console.log(e); }
}

// =============================
// RENDER DOCUMENT LIST
// =============================

function renderDocuments(documents) {
    UI.documents.empty();

    let items = [];
    documents.forEach(doc => {
        items.push([doc.documentType, `
        <li class="list-group-item"  data-search="${doc.documentType}${doc.documentNumber || ""}${doc.expiryDate}">
    <table style="width: 100%; table-layout: fixed;">
        <tr>
            <td style="width:30px">
               <input class="form-check-input me-1 chk_file" type="checkbox" value="${doc.documentId}" id="doc_${doc.documentId}"> 
            </td>
            <td class="text_over">
               <label class="form-check-label" for="doc_${doc.documentId}">
                 <i class="fa-solid fa-file-shield"></i> ${doc.documentType || "Document"}
               </label>
            </td>
           <td style="width:80px">
             <a class="btn btn-sm btn-outline-light open_poopup" data-len="${doc.contentLength}" data-type="${doc.documentType}" data-num="${doc.documentNumber || ""}" data-expiry="${doc.expiryDate}" data-dt="${doc.createdUtc}" style="float: right; margin-left: 5px; border: 0;" ><i class="fa-solid fa-circle-info"></i></a>
             <a class="btn btn-sm btn-outline-light doc-button" data-type="own" style="float: right; border: 0;"  data-id="${doc.documentId}"><i class="fa-solid fa-download"></i></a>
           </td>
        </tr>
    </table> 
  </li> `]);
    });
    items.sort(function (x, y) {
        return x[0].localeCompare(y[0]);
    });
    $.each(items, function (i, item) {
        UI.documents.append(item[1]);
    });

}

function renderDocuments_share(documents) {
    UI.documents_shared_acc.empty();
    UI.documents_shared_req.empty();

    let items = [];
    let user_list_acc = [];
    let user_list_req = [];
    documents.forEach(doc => {
        if (doc.verificationStatus == 'unverified') {
            if (user_list_req.indexOf(doc.ownerId) == -1) {
                user_list_req.push(doc.ownerId);
            }
        }
        else {
            if (user_list_acc.indexOf(doc.ownerId) == -1) {
                user_list_acc.push(doc.ownerId);
            }
        }
    });
    documents.forEach(doc => {
        items.push([doc.documentType, doc]);
    });
    items.sort(function (x, y) {
        return x[0].localeCompare(y[0]);
    });

    $('#doc_cnt_1').html(user_list_acc.length);
    $('#doc_cnt_2').html(user_list_req.length);
    if (user_list_acc.length == 0) {
        UI.documents_shared_acc.html('<div style="width:100%; text-align:center">-You don’t have any active shared documents at the moment.-</div>');
    }

    $.each(user_list_acc, function (i, user) {
        let username = '';
        let num = '';
        let cnt = 0;
        let li_list = '';

        $.each(items, function (j, item) {
            var doc = item[1];
            if (user == doc.ownerId) {
                username = doc.ownerName;
                num = doc.ownerId;
                cnt++;
                li_list += `<li class="list-group-item items_li hide_li">
                        <table style="width: 100%; table-layout: fixed;">
                            <tr>
                                <td class="text_over">
                                    <label class="form-check-label" >
                                        <i class="fa-solid fa-file-shield"></i> ${doc.documentType || "Document"}
                                    </label>
                                </td>
                                <td style="width:80px">
                                     <a class="btn btn-sm btn-outline-light open_poopup" data-len="${doc.contentLength}" data-type="${doc.documentType}" data-num="${doc.documentNumber || ""}" data-expiry="${doc.expiryDate}" data-dt="${doc.createdUtc}" style="float: right; margin-left: 5px; border: 0;" ><i class="fa-solid fa-circle-info"></i></a>
                                     <a class="btn btn-sm btn-outline-light doc-button" style="float: right; border: 0;" data-type="shared" data-id="${doc.documentId}"><i class="fa-solid fa-download"></i></a>
                                </td>
                            </tr>
                        </table>
                    </li>`;
            }
        });
        li_list = `<ul class="list-group "  ><li class="list-group-item header usergroupheader">
                        <table style="width: 100%; table-layout: fixed;">
                            <tr>
                                <td rowspan="2" style="font-size: 18px; width:50px">
                                    <i class="fa-solid fa-user-shield"></i> 
                                </td>
                                <td  class="text_over">${num}</td>
                                <td  rowspan="2" style="width:40px">
                                    <span class="badge text-bg-primary ">${cnt}</span>
                                </td>
                            </tr>
                            <tr>
                                <td style="font-size: 12px;">
                                    ${username}
                                </td>
                            </tr>
                        </table>
                    </li>`+ li_list + '</ul>';
        UI.documents_shared_acc.append(li_list);

    });

    if (user_list_req.length == 0) {
        UI.documents_shared_req.html('<div style="width:100%; text-align:center">-You don’t have any pending requests to accept shared documents at the moment.-</div>');
    }
    $.each(user_list_req, function (i, user) {
        let username = '';
        let num = '';
        let cnt = 0;
        let li_list = '';
        let shareids = '';
        $.each(items, function (j, item) {
            var doc = item[1];
            if (user == doc.ownerId) {
                username = doc.ownerName;
                num = doc.ownerId;
                if (shareids == '') {
                    shareids = doc.shareId;
                }
                else {
                    shareids += ',' + doc.shareId;
                }
                cnt++;
            }
        });
        li_list = `<ul class="list-group "  > <li class="list-group-item header " style="cursor:default ;" >
                        <table style="width: 100%; table-layout: fixed;">
                            <tr>
                                <td rowspan="2" style="width:50px">
                                    <span class="badge text-bg-primary "><i class="fa-regular fa-file"></i> ${cnt}</span>
                                </td>
                                <td class="text_over">${num}</td>
                                <td rowspan="2" style="width:80px;">
                                    <a class="btn btn-sm btn-success btn_accept_req" data-id="${shareids}" ><i class="fa-regular fa-circle-check"></i> Accept</a>
                                </td>
                            </tr>
                            <tr>
                                <td style="font-size: 12px;">
                                    ${username}
                                </td>
                            </tr>
                        </table>
                    </li></ul>`;
        UI.documents_shared_req.append(li_list);
    });

    if (user_list_acc.length == 0 && user_list_req.length != 0) {
        UI.documents_shared_acc.hide();
        UI.documents_shared_req.show();
        $('#card_doc_shared_box a.btn_tab_.active').removeClass('active');
        $('#card_doc_shared_box a[data-id="item_box_list_shared_req"]').addClass('active');
    }
}

function renderShares(shares) {
    let list = '';
    for (const share of shares) {
        list += `<div style="width: 100%; border-bottom:1px solid #7f9a89 ; margin-bottom: 10px;padding: 0 0 10px 0;">
        <table style="width: 100%;">
            <tr>
                <td style="padding: 5px;">${share.shareCodeHint} - ${share.state}</td>
            </tr>
            <tr>
                <td style="padding: 5px;"> ${share.documentCount} docs - Expires ${formatUtcDate(share.expiresUtc)}</td>
            </tr>
            <tr>
                <td style="padding: 5px;">${share.maskedPhoneNumber}${share.recipientEmail ? ` - ${share.recipientEmail}` : ""}</td>
            </tr>
            <tr>
                <td style="padding: 5px;">
                    <a class="btn btn-xs btn-warning btn_audit" data-id="${share.shareId}">Audit</a>
                    <a class="btn btn-xs btn-danger btn_revoke" data-id="${share.shareId}">Revoke</a>
                </td>
            </tr>
        </table>
    </div>`;
    }
    $('#share_old').html(list);
}

function formatUtcDate(dateString) {
    if (!dateString || dateString == 'null' || dateString == 'NA') return "-na-";
    const date = new Date(dateString);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    let day = date.getUTCDate();
    let month = months[date.getUTCMonth()];
    let year = date.getUTCFullYear();

    let hours = date.getUTCHours();
    let minutes = date.getUTCMinutes();

    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    hours = hours ? hours : 12; // convert 0 → 12
    minutes = minutes.toString().padStart(2, "0");
    return `${day} ${month} ${year} ${hours}:${minutes}${ampm} UTC`;
}

function formatUtcDateOnly(dateString) {
    if (!dateString || dateString == 'null' || dateString == 'NA') return "-na-";
    const date = new Date(dateString);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    let day = date.getUTCDate();
    let month = months[date.getUTCMonth()];
    let year = date.getUTCFullYear();

    return `${day} ${month} ${year}`;
}

function formatUtcDateTimeNoLabel(dateString) {
    if (!dateString || dateString == 'null' || dateString == 'NA') return "-na-";
    const date = new Date(dateString);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    let day = date.getUTCDate();
    let month = months[date.getUTCMonth()];
    let year = date.getUTCFullYear();

    let hours = date.getUTCHours();
    let minutes = date.getUTCMinutes();

    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    hours = hours ? hours : 12;
    minutes = minutes.toString().padStart(2, "0");
    return `${day} ${month} ${year} ${hours}:${minutes}${ampm}`;
}

function getCookieValue(name) {
    let match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
    return match ? decodeURIComponent(match[1]) : undefined;
}




// =============================
// NOMINEES
// =============================

function getNomineeStateName(state) {
    const s = (state !== undefined && state !== null) ? state.toString().toLowerCase() : "";
    if (s === "0" || s === "pendingacceptance") return "pendingacceptance";
    if (s === "1" || s === "pendingregistration") return "pendingregistration";
    if (s === "2" || s === "active") return "active";
    if (s === "3" || s === "revoked") return "revoked";
    if (s === "4" || s === "declined") return "declined";
    if (s === "5" || s === "expired") return "expired";
    return "unknown";
}
function getNomineeStateDisplay(state) {
    const s = (state !== undefined && state !== null) ? state.toString().toLowerCase() : "";
    if (s === "0" || s === "pendingacceptance") return "Pending Acceptance";
    if (s === "1" || s === "pendingregistration") return "Pending Registration";
    if (s === "2" || s === "active") return "Active";
    if (s === "3" || s === "revoked") return "Revoked";
    if (s === "4" || s === "declined") return "Declined";
    if (s === "5" || s === "expired") return "Expired";
    return "Unknown";
}

async function loadNominees() {
    try {
        $('#loader').show();
        const nominees = await api('/api/vault/nominees', {
            headers: { Authorization: `Bearer ${jwtToken}` }
        });
        renderNominees(nominees || []);
        $('#loader').hide();
    } catch (e) {
        $('#loader').hide();
        console.log('loadNominees error', e);
    }
}

function renderNominees(nominees) {
    const max = 3;

    // Filter out revoked, declined, expired
    const activeNominees = nominees.filter(function (n) {
        const stateKey = getNomineeStateName(n.State);
        return !['revoked', 'declined', 'expired'].includes(stateKey);
    });

    const count = activeNominees.length;

    $('#nominee_count_lbl').text(`(${count} of ${max} max)`);
    $('#nominee_list_ul').empty();

    if (count === 0) {
        $('#nominee_empty_txt').show();
        $('#btn_invite_nominee').removeClass('disabled').css('opacity', '1');
        return;
    }

    $('#nominee_empty_txt').hide();

    activeNominees.forEach(function (n) {
        const nomineeId = n.NomineeId;
        const maskedPhone = n.MaskedPhone || '';
        const nomineeName = n.NomineeName || '';
        const stateKey = getNomineeStateName(n.State);
        const stateLabel = getNomineeStateDisplay(stateKey);
        const createdUtc = n.CreatedUtc || '';

    // rest stays the same

        $('#nominee_list_ul').append(`
            <li class="list-group-item" style="background: transparent; border-color: #375068;">
                <table style="width: 100%; table-layout: fixed;">
                    <tr>
                        <td style="width: 34px; font-size: 18px;">
                            <i class="fa-solid fa-user-shield"></i>
                        </td>
                        <td>
                            <div style="font-size: 14px;">${nomineeName || maskedPhone}</div>
                            <div style="font-size: 12px; color: #94a3b8;">${maskedPhone} &mdash; ${stateLabel}</div>
                            <div style="font-size: 11px; color: #64748b;">Added ${formatUtcDate(createdUtc)}</div>
                        </td>
                        <td style="width: 80px; text-align: right;">
                            <a class="btn btn-sm btn-outline-danger btn_revoke_nominee" data-id="${nomineeId}">
                                <i class="fa-solid fa-trash-can"></i>
                            </a>
                        </td>
                    </tr>
                </table>
            </li>
        `);
    });
}


// =============================
// SUBSCRIPTION / PAYMENTS
// =============================

async function loadSubscription() {
    if (!jwtToken) return;

    try {
        $('#loader').show();
        const plan = await api('/api/subscription/plan', {
            headers: { Authorization: `Bearer ${jwtToken}` }
        });
        renderSubscription(plan);
    } catch (e) {
        console.log('loadSubscription error', e);
        $('#planHint').text('Could not load your plan. Pull to refresh and try again.');
    } finally {
        $('#loader').hide();
    }

    try {
        const subConfig = await api('/api/subscription/config', {
            headers: { Authorization: `Bearer ${jwtToken}` }
        });
        if (subConfig) {
            if (subConfig.monthlyDisplayPrice) $('#monthlyPriceText').text(subConfig.monthlyDisplayPrice);
            if (subConfig.yearlyDisplayPrice) $('#yearlyPriceText').text(subConfig.yearlyDisplayPrice);
            if (subConfig.paidPlanMaxFiles) $('#proLimitText').text(subConfig.paidPlanMaxFiles);
        }
    } catch (e) {
        console.log('loadSubscription config error', e);
    }

    await loadPaymentHistory();
}

// function renderSubscription(plan) {
//     if (!plan) return;
//     currentPlanInfo = plan;

//     if (plan.isSubscribed) {
//         $('#show_upgrade').hide();
//         $('#show_upgrade_pro').show();
//         $('#headerPlanLabel').text(plan.planName || 'Pro');
//     } else {
//         $('#show_upgrade').show();
//         $('#show_upgrade_pro').hide();
//     }

//     const planName = plan.planName || 'Free';
//     $('#planBadge').text(planName);
//     $('#planBadge').removeClass('plan-badge--free plan-badge--pro')
//         .addClass(planName.toLowerCase() === 'free' ? 'plan-badge--free' : 'plan-badge--pro');

//     $('#usageText').text(`${plan.currentFileCount} of ${plan.maxFiles} files`);

//     const pct = plan.maxFiles > 0 ? Math.min(100, Math.round((plan.currentFileCount / plan.maxFiles) * 100)) : 0;
//     $('#usageBarFill').css('width', pct + '%');
//     if (pct >= 100) {
//         $('#usageBarFill').css('background-color', '#ef4444');
//     } else if (pct >= 80) {
//         $('#usageBarFill').css('background-color', '#f59e0b');
//     } else {
//         $('#usageBarFill').css('background-color', '#25d366');
//     }

//     if (plan.isSubscribed) {
//         $('#planHint').text(`Pro plan storage. Remaining: ${plan.maxFiles - plan.currentFileCount} files.`);
//         $('#upgradeActions').hide();
//         $('#activeSubDetails').show();
//         if (plan.expiresUtc) {
//             $('#expiryDateText').text(formatUtcDate(plan.expiresUtc));
//         }
//     } else {
//         $('#planHint').text(`Free plan storage. Remaining: ${plan.maxFiles - plan.currentFileCount} files.${plan.paidPlanMaxFiles ? ' Upgrade to unlock ' + plan.paidPlanMaxFiles + ' files.' : ''}`);
//         $('#upgradeActions').show();
//         $('#activeSubDetails').hide();
//     }
// }
function renderSubscription(plan) {
    if (!plan) return;
    currentPlanInfo = plan;

    if (plan.isSubscribed) {
        $('#show_upgrade').hide();
        $('#show_upgrade_pro').show();
        $('#headerPlanLabel').text(plan.planName || 'Pro');
    } else {
        $('#show_upgrade').show();
        $('#show_upgrade_pro').hide();
    }

    const planName = plan.planName || 'Free';
    $('#planBadge').text(planName);
    $('#planBadge').removeClass('plan-badge--free plan-badge--pro')
        .addClass(planName.toLowerCase() === 'free' ? 'plan-badge--free' : 'plan-badge--pro');

    $('#usageText').text(`${plan.currentFileCount} of ${plan.maxFiles} files`);

    const pct = plan.maxFiles > 0 ? Math.min(100, Math.round((plan.currentFileCount / plan.maxFiles) * 100)) : 0;
    $('#usageBarFill').css('width', pct + '%');
    if (pct >= 100) {
        $('#usageBarFill').css('background-color', '#ef4444');
    } else if (pct >= 80) {
        $('#usageBarFill').css('background-color', '#f59e0b');
    } else {
        $('#usageBarFill').css('background-color', '#25d366');
    }

    // Reset both pro buttons to default first
    $('#btn_upgrade_monthly, #btn_upgrade_yearly').removeClass('btn-current-plan');
    $('#btn_upgrade_monthly').html('👑 Upgrade to Pro Monthly');
    $('#btn_upgrade_yearly').html('👑 Upgrade to Pro Yearly');
    $('#freePlanBtn').text('Current Plan');

    if (plan.isSubscribed) {
        $('#planHint').text(`Pro plan storage. Remaining: ${plan.maxFiles - plan.currentFileCount} files.`);
        $('#activeSubDetails').show();
        if (plan.expiresUtc) {
            $('#expiryDateText').text(formatUtcDate(plan.expiresUtc));
        }

        // Free card becomes informational, not "current"
        $('#freePlanBtn').text('Already Included');

        // Mark whichever cycle was purchased
        if (plan.billingCycle) {
            const activeBtn = $(`#upgradeActions a[data-cycle="${plan.billingCycle}"]`);
            activeBtn.addClass('btn-current-plan').html('Current Plan');
        }
    } else {
        $('#planHint').text(`Free plan storage. Remaining: ${plan.maxFiles - plan.currentFileCount} files.${plan.paidPlanMaxFiles ? ' Upgrade to unlock ' + plan.paidPlanMaxFiles + ' files.' : ''}`);
        $('#activeSubDetails').hide();
    }
}

async function loadPaymentHistory() {
    try {
        const payments = await api('/api/subscription/payments', {
            headers: { Authorization: `Bearer ${jwtToken}` }
        });
        renderPaymentHistory(payments || []);
    } catch (e) {
        console.log('loadPaymentHistory error', e);
        $('#paymentList').html('<li class="payment-item-empty">Failed to load payment history.</li>');
    }
}

function renderPaymentHistory(payments) {
    if (!payments || payments.length === 0) {
        $('#paymentList').html('<li class="payment-item-empty">No billing history found.</li>');
        return;
    }
    let htm = '';
    payments.forEach(function (item) {
        const amount = ((item.amountPaid || 0) / 100).toFixed(2);
        const date = formatUtcDateOnly(item.paidUtc);
        const status = item.status || 'Unknown';
        htm += `<li class="payment-item">
            <div class="payment-main">
                <span class="payment-amount">$${amount} USD</span>
                <span class="payment-plan">${item.planName || ''} (${item.billingCycle || ''})</span>
            </div>
            <div class="payment-sub">
                <span class="payment-date">${date}</span>
                <span class="payment-status status-${status.toLowerCase()}">${status}</span>
            </div>
        </li>`;
    });
    $('#paymentList').html(htm);
}

async function startCheckout(cycle) {
    const btn = cycle === 'Monthly' ? $('#btn_upgrade_monthly') : $('#btn_upgrade_yearly');
    const originalHtm = btn.html();
    btn.html('Redirecting...');

    try {
        const payload = await api('/api/subscription/checkout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${jwtToken}` },
            data: { billingCycle: cycle }
        });

        if (payload && payload.checkoutUrl) {
            window.location.href = payload.checkoutUrl;
        } else {
            alert('Could not start checkout: ' + (payload && payload.error ? payload.error : 'Unknown error'));
            btn.html(originalHtm);
        }
    } catch (e) {
        console.log('startCheckout error', e);
        alert('Checkout failed. Please try again.');
        btn.html(originalHtm);
    }
}

function checkPaymentReturn() {
    const p = new URLSearchParams(location.search);
    const status = p.get('payment');
    if (!status) return;

    if (status === 'success') {
        $('#toastMessage').text('Payment Successful! Your subscription is now active.');
        $('#paymentToast').removeClass('toast--warning').addClass('toast--success').show();
        loadSubscription();
    } else if (status === 'cancelled') {
        $('#toastMessage').text('Payment Cancelled. Feel free to upgrade at any time.');
        $('#paymentToast').removeClass('toast--success').addClass('toast--warning').show();
    } else {
        return;
    }

    const url = new URL(window.location.href);
    url.searchParams.delete('payment');
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);

    setTimeout(function () {
        $('#paymentToast').fadeOut();
    }, 8000);
}



// =============================
// EVENTS
// =============================
$(function () {


    $('#show_upgrade, #show_upgrade_pro').click(function () {
        $('#card_upgrade').show();
        $('#card_doc').hide();
        loadSubscription();
    });

    $('#cnl_box_upgrade').click(function () {
        $('#card_upgrade').hide();
        $('#card_doc').show();
    });

    $('#btn_upgrade_monthly').click(function (e) {
        e.preventDefault();
        startCheckout('Monthly');
    });

    $('#btn_upgrade_yearly').click(function (e) {
        e.preventDefault();
        startCheckout('Yearly');
    });

    $('#toastCloseBtn').click(function () {
        $('#paymentToast').hide();
    });
   
    $(document).on('click', '.btn_accept_req', function () {
        let ids = $(this).attr("data-id").split(',');
        $.each(ids, async function (i, id) {
            await api('/api/share-auth/verify', {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${jwtToken}`
                },
                data: {
                    shareId: id
                }
            });
        });
        load_sharedDocuments();
    });

    $(document).on('click', '.usergroupheader', function () {
        let pid = $(this).parent().find('li.hide_li').toggle();
    });
    $(document).on("click", ".btn_tab_", function () {
        if (!$(this).hasClass('active')) {
            let id = $(this).attr('data-id');
            let type = $(this).attr('data-type');
            if (type == 'btn') {
                $('#card_doc_shared_box a.btn_tab_').removeClass('active');
                $(this).addClass('active');
                $('#item_box_list_shared_acc').hide();
                $('#item_box_list_shared_req').hide();
                $('#' + id).show();
            }
            else if (type = 'folder') {
                $('.folder_menu div.btn_tab_').removeClass('active');
                $('.folder_menu .fa-folder-open').removeClass('fa-folder-open').addClass('fa-folder');
                $(this).find('i.fa-folder').removeClass('fa-folder').addClass('fa-folder-open');
                $(this).addClass('active');
                $('#card_doc_own_box').hide();
                $('#card_doc_shared_box').hide();
                $('#' + id).show();
            }
        }
    });
    // Invite Nominee
    $('#btn_invite_nominee').click(async function () {
        $('#nominee_err_txt').text('');

        const phone = $('#txt_nominee_phone').val().trim();
        const name = $('#txt_nominee_name').val().trim();

        if (!phone) {
            $('#nominee_err_txt').text('Please enter a phone number.');
            return;
        }

        try {
            $('#loader').show();
            $('#nominee_err_txt').text('Sending invitation...');

            const res = await api('/api/vault/nominees', {
                method: 'POST',
                headers: { Authorization: `Bearer ${jwtToken}` },
                data: {
                    nomineePhone: phone,
                    nomineeName: name || null
                }
            });

            $('#loader').hide();
            $('#nominee_err_txt').text('Nominee invited successfully.');

            // Clear inputs
            $('#txt_nominee_phone').val('');
            $('#txt_nominee_name').val('');

            await loadNominees();

        } catch (e) {
            $('#loader').hide();
            console.log('invite nominee error', e);
            $('#nominee_err_txt').text('Invitation failed. Please try again.');
        }
    });

    $(document).on('click', '.btn_revoke_nominee', function () {
        const id = $(this).attr('data-id');
        if (!id) return;
        if (!confirm('Are you sure you want to revoke this nominee?')) return;

        $('#loader').show();
        api(`/api/vault/nominees/${encodeURIComponent(id)}/revoke`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${jwtToken}` }
        }).then(async function () {
            $('#loader').hide();
            await loadNominees();
        }).catch(function (e) {
            $('#loader').hide();
            console.log('revokeNominee error', e);
        });
    });

    $(document).on("click", ".btn_audit", function () {
        let id = $(this).attr('data-id');
        loadAudit(id);
    });
    $("#whatsappLogin").click(function () {
        $('#loader').show();
    })
    $(document).on("click", ".btn_revoke", function () {
        let id = $(this).attr('data-id');
        revokeShare(id);
    });
    $('.modalclose').click(function () {
        $('#infopopup').hide();
    });
    $('#logout_btn').click(function () {
        $('#card_1').show();
        $('#card_2_1').hide();
        $('#card_2').hide();
        $('#card_doc').hide();
        $('#card_doc_share').hide();
        $('#card_share').hide();
        $('#card_setting').hide();
        $('.btn_homewht').show();
        $('#msg_txt').text('You are now securely logged out.');
        try {
            sessionStorage.removeItem(`orionOwnerExchangeToken:${shareToken}`);
            sessionStorage.removeItem(`orionShareJwt`);
            sessionStorage.removeItem(`loginmode`);
            jwtToken = sessionStorage.getItem("orionShareJwt") || null;
            pollingHandle = null;
            loginmode = null;
            ownerExchangeToken = null;
            shareToken = "";
        }
        catch (e) { console.log(e); }
    });


    let reminderEnabled = false; // local-only state, backend not live yet

$('#reminder_toggle').click(function () {
    reminderEnabled = !reminderEnabled;

    if (reminderEnabled) {
        $(this).removeClass('fa-toggle-off').addClass('fa-toggle-on');
        $(this).css('color', '#25D366'); // green when ON
    } else {
        $(this).removeClass('fa-toggle-on').addClass('fa-toggle-off');
        $(this).css('color', '#a4a4a4'); // grey when OFF
    }

    // TODO: once mentor's API is live, call it here:
    // api('/api/vault/reminder-settings', {
    //     method: 'POST',
    //     headers: { Authorization: `Bearer ${jwtToken}` },
    //     data: { enabled: reminderEnabled }
    // });
});


    $('#show_setting').click(function () {
        $('#card_setting').show();
        $('#card_doc').hide();
        loadShares();
        loadNominees();
    });

    $('#cnl_box_setting').click(function () {
        $('#card_setting').hide();
        $('#card_doc').show();
    });

    $(document).on("click", ".open_poopup", function () {
        let htm = `<table><tr><td>Document:</td><td>` + $(this).attr('data-type') + `</td></tr>
<tr><td>Number:</td><td>`+ $(this).attr('data-num') + `</td></tr>
<tr><td>Expiry Date:</td><td>`+ formatUtcDateOnly($(this).attr('data-expiry')) + `</td></tr>
<tr><td>Uploaded on</td><td>`+ formatUtcDateTimeNoLabel($(this).attr('data-dt')) + `</td></tr>
<tr><td>Size:</td><td>`+ formatBytes(Number($(this).attr('data-len'))) + `</td></tr></table>`;
        $('#infopopup .modaltitle').html('Document Details');
        $('#infopopup .modalbody').html(htm);
        $('#infopopup').show();
    });

    $(document).on("click", ".doc-button", async function () {

        const id = $(this).data("id");
        let type = $(this).attr('data-type');
        if (!id) return;

        try {
            let sub_path = `/api/share/documents/${id}/download`;
            if (type == 'own') { sub_path = `/api/vault/documents/${id}/download`; }
            const response = await fetch(
                apiBaseUrl + sub_path,
                {
                    headers: { Authorization: `Bearer ${jwtToken}` }
                }
            );

            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "document";
            a.click();
            URL.revokeObjectURL(url);

        } catch (e) {

            showError("Download failed");

        }

    });

    $(document).on('change', ".chk_file", function () {
        let len = $('input.chk_file:checked');
        if (len.length > 0) {

            $('#share_btns').show();
            //$('#item_box_list').css({ 'height': 'calc(100% - 245px)' });
        }
        else {
            $('#share_btns').hide();
            //$('#item_box_list').css({ 'height': 'calc(100% - 155px)' });
        }
    });

    $(document).on('change', ".chk_hrs_radio", function () {
        var selectedValue = $('input[name="expiringtype"]:checked').val();
        if (selectedValue == 'hrs') {
            $('.hr_cls1').addClass('bdr_box');
            $('.hr_cls2').removeClass('bdr_box');
            $('#txt_hrs').prop('disabled', false);
        }
        else {
            $('.hr_cls2').addClass('bdr_box');
            $('.hr_cls1').removeClass('bdr_box');
            $('#txt_hrs').prop('disabled', true);
        }
    });

    $('.search_keyup').keyup(function () {
        var $cols = $('#item_box_list_li li.list-group-item');
        var val = $.trim($(this).val()).replace(/ +/g, ' ').toLowerCase();

        $cols.show().filter(function () {
            var text = $(this).attr('data-search').replace(/\s+/g, ' ').toLowerCase();
            return !~text.indexOf(val);
        }).hide();
    });

    $('.btn_share_docs').click(function () {
        let len = $('input.chk_file:checked');
        if (len.length > 0) {
            if (len.length == 1) {
                $('#cnt_shrdoc').text(len.length + ' Document');
            }
            else
                $('#cnt_shrdoc').text(len.length + ' Documents');

            $('#card_share').show();
            $('#card_doc').hide();

        }
    });
    $('#copy_btn').click(function () {
        navigator.clipboard.writeText($('#link_txt').text());
    });

    $('#cnl_box_share').click(function () {
        $('#card_share').hide();
        $('#card_doc').show();

        $('#link_box').hide();
        $('#form_link').show();
        $('#txt_whtnumber').val('');

        $('#txt_email').val('');
        $('#txt_hrs').val('24');
    });

    $('.btn_docs_delete').click(function () {
        let len = $('input.chk_file:checked');
        if (len.length > 0) {
            if (confirm("Do you really want to delete selected file(s)?")) {
                len.each(async function () {
                    var item = $(this);
                    const res = await api('/api/vault/documents/' + encodeURIComponent(item.val()), {
                        method: "DELETE",
                        headers: {
                            Authorization: `Bearer ${jwtToken}`
                        }
                    });
                });
                loadDocuments();
            }
        }
    });

    $('#btn_get_link').click(async function () {
        try {
            let phoneNumber = $('#txt_whtnumber').val();
            let ccdoe = $('.txt_countrycode').attr('data-id');
            let shareEmailInput = $('#txt_email').val();
            let shareExpiryHoursInput = $('#txt_hrs').val();
            var selectedValue = $('input[name="expiringtype"]:checked').val();
            if (selectedValue == 'forever') {
                shareExpiryHoursInput = '0';
            }
            let shareMaxViewsInput = $('#txt_views').val();
            $('#err_txt').text('');

            if (ccdoe == '0') {
                $('#err_txt').text('Please select contry code.');
            }
            else {
                if (phoneNumber != '' && shareExpiryHoursInput != '' && shareExpiryHoursInput != '0' && Number(shareExpiryHoursInput) > 0 && shareMaxViewsInput != '') {
                    let len = $('input.chk_file:checked');
                    let documentIds = [];

                    phoneNumber = ccdoe + phoneNumber;
                    len.each(function () {
                        let item = $(this);
                        documentIds.push(item.val());
                    });
                    const payload = await api("/api/vault/shares", {
                        method: "POST",
                        headers: {
                            Authorization: `Bearer ${jwtToken}`
                        },
                        data: {
                            phoneNumber,
                            recipientEmail: shareEmailInput.trim() || null,
                            documentIds,
                            expiresInHours: Number(shareExpiryHoursInput || 24),
                            maxViews: Number(shareMaxViewsInput || 3)
                        }
                    });

                    $('#link_box').show();
                    $('#form_link').hide();

                    $('#link_txt').text(payload.url);
                    // latestShareLink.textContent = payload.url;
                    // latestShareMeta.textContent = `${payload.maskedPhoneNumber} - Expires ${formatDate(payload.expiresUtc)} - Max views ${payload.maxViews}`;
                    $('#send_whts').attr('href', payload.delivery?.whatsAppShareUrl || "#");
                    // shareWhatsAppButton.classList.toggle("hidden", !payload.delivery?.whatsAppShareUrl);
                    if (shareEmailInput.trim() != '') {
                        $('#send_email').attr('href', payload.delivery?.emailShareUrl || "#").show();
                    }
                    else {
                        $('#send_email').hide();
                    }

                    $('#txt_det_share').html('<i class="fa-regular fa-circle-check"></i> Your secure link is ready<br/>' + payload.maskedPhoneNumber + ' - Expires ' + formatUtcDate(payload.expiresUtc));

                    //shareEmailButton.classList.toggle("hidden", !payload.delivery?.emailShareUrl);
                    //latestShareCard.classList.remove("hidden");
                    //setShareStatus("Secure share created.");
                }
                else {
                    $('#err_txt').text('Invalid Data Entered.');
                }
            }
        }
        catch (e) {
            console.log(e);
            $('#err_txt').text('Invalid data entered.');
        }
    });

    $('.ddl_countrycode').click(function () {
        $('#ddl_box_country').show();
        $('#txt_country_search').focus();
    });
    $('.main_box_country li').click(function () {
        var code = $(this).attr('data-code');
        $('#ddl_box_country').hide();
        $('.txt_countrycode').attr('data-id', code).text(code);
    });


    $('#txt_country_search').keyup(function () {
        var $cols = $('.main_box_country_body li');
        var val = $.trim($(this).val()).replace(/ +/g, ' ').toLowerCase();

        $cols.show().filter(function () {
            var text = $(this).text().replace(/\s+/g, ' ').toLowerCase();
            return !~text.indexOf(val);
        }).hide();
    });

    $('#btn_skip_webauth').click(async function () {
        await loadDocuments();
    });
    $('#btn_skip_webauth2').click(async function () {
        Cookies.set('user_cho', 'no', {
            expires: 30,
            secure: true
        });
        await loadDocuments();
    });
    $('#btn_webauth').click(async function () {
        const registerBiometrics = window.confirm("Would you like to use Face/Fingerprint ID for future sign-ins on this device?");
        if (registerBiometrics) {
            try {
                $('#lbl_webauth_msg').text("Registering biometric device...");
                const success = await registerCredential(apiBaseUrl, jwtToken);
                if (success) {
                    alert("Biometric registration successful! You can now sign in using biometrics on this device.");
                } else {
                    alert("Biometric registration failed.");
                }
            } catch (err) {
                console.error(err);
                $('#bio_box_setting').show();
                $('#lbl_webauth_msg').html(err.name+'<br/>'+err.message+'<br/>'+err.stack);
                alert("An error occurred during biometric registration: " + err.message);
            } finally {
                //$('#lbl_webauth_msg').text("Vault loaded.");
                await loadDocuments();
            }
        }
        else {
            $('#lbl_webauth_msg').text('');
             
        }
    });

    $('.btn_homewht').hide();
    $('#msg_txt').text('Please Wait...');
    startSession();

});