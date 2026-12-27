$(function () {
    "use strict";
    
    var worker
    var sourceLines
    var disable_writes = false // prevent all writes (edit, create/delete folder or program, copy/rename program)
    var untrusted_origin = '' // if not '', then the origin of the page is not trusted
    
    window.icons = true // default display of folder contents is the "classic" icon display
    window.names = 'down' // 'down' means A->Z; 'up' means Z->A; '' means ordering by dates
    window.dates = ''     // 'down' means early->late; 'up' means late->early; '''' means ordering by names

    var onNavigate = {
        callbacks: [],
        on: function (callback) { this.callbacks.push(callback) },  // Callback must itself take a callback as a parameter, and call it when it is ready to navigate!
        trigger: function (callback) {
            var cbs = this.callbacks
            this.callbacks = []
            var count = cbs.length
            if (!count)
                callback()
            else
                for (var i = 0; i < cbs.length; i++)
                    cbs[i](function () { if (! --count) callback() })
        }
    }
    
    function parseVersionHeader( source ) { // null if sourceLines already exists
    	if (source !== null) sourceLines = source.split("\n")
        else source = 'already exists\n'
        let header = sourceLines[0]
        // Remove a newline or similar character at the end of header:
        if (header.charCodeAt(header.length-1) < 32) header = header.substring(0,header.length-1)
            let rest = source.substr( sourceLines[0].length+1 )
        let ret = {
            version: null,
            lang: '', // 'vpython' (default) or 'javascript' or a string that is neither (e.g. when editing header)
            wasm: false,
            nodictionary: false,
            source: rest,
            ok: false,
            unpackaged: false,
            isCurrent: false
        }
        // Here are the possible headers (version can be for example 3.2 or 3.3dev)
        // 2 entries: 'JavaScript 3.2', 'GlowScript 3.2'
        // 3 entries: 'GlowScript 3.2 VPython', 'GlowScript 3.2 JavaScript', 'Web VPython 3.2', 'Web VPython 3.3dev'
        // 4 entries: 'GlowScript 3.2 VPython nodictionary', 'Web VPython 3.2 nodictionary', 'Web VPython 3.2 wasm'
        header = header.toLowerCase()
        header = header.split(" ")
        if (header.length === undefined) return ret
        if (header[0] == ' ') return ret
        let elements = []
        for (let i=0; i<header.length; i++) { // remove empty strings corresponding to spaces
            if (header[i] != '') elements.push(header[i])
        }
    	if (elements.length < 2 || elements.length > 4) return ret
        if (elements[0] != 'glowscript' && elements[0] != 'web' && elements[0] != 'javascript') return ret
        let ver
        if (elements.length == 2) {
            if (elements[0] != 'glowscript' && elements[0] != 'javascript') return ret
            ret.lang = 'javascript'
            ver = elements[1]
        } else if (elements.length == 3) {
            if (elements[0] == 'web' && elements[1] == 'vpython') {
                ret.lang = 'vpython'
                ver = elements[2]
            } else {
                if (elements[0] != 'glowscript') return ret
                if (elements[2] != 'javascript' && elements[2] != 'vpython') return ret
                ret.lang = elements[2]
                ver = elements[1]
            }
        } else { // 4 elements
            if (elements[0] == 'web' && elements[1] == 'vpython') {
                ret.lang = 'vpython'
                ver = elements[2]
                if (elements[3] == 'nodictionary') ret.nodictionary = true
                else if (elements[3] == 'wasm') ret.wasm = true
                else return ret
            }
        }

        let okv = parseVersionHeader.okVersions[ver]
        if (okv === undefined) okv = false
        // Prior to version 3.0, we stripped the header line from the source:
        else if (Number(okv) < 3.0) source = source.substr(sourceLines[0].length+1) 
        let unpackaged = (okv === "unpackaged")
        return {
            version: okv,
            lang: ret.lang,
            wasm: ret.wasm,
            nodictionary: ret.nodictionary,
            source: source, 
            ok: okv, 
            unpackaged:unpackaged, 
            isCurrent: okv && (unpackaged || ver==parseVersionHeader.defaultVersion) 
        }
    }
        
    parseVersionHeader.defaultVersion = "3.2"
    parseVersionHeader.defaultHeader = "Web VPython " + parseVersionHeader.defaultVersion
    parseVersionHeader.errorMessage = "Web VPython " + parseVersionHeader.defaultVersion +
                                 ' (or JavaScript ' + parseVersionHeader.defaultVersion + ')'
    // Map each version that can be loaded to a packaged version (usually itself), or "unpackaged" if it is the current development version
    parseVersionHeader.okVersions = {
        __proto__: null,
        "0.3": "0.3",
        "0.4": "0.4",
        "0.5": "0.5",
        "0.6": "0.6",
        "0.7": "0.7",
        "1.0": "1.0",
        "1.1": "1.1",
        "2.0": "2.0",
        "2.1": "2.1",
        "2.2": "2.2",
        "2.3": "2.3",
        "2.4": "2.4",
        "2.5": "2.5",
        "2.6": "2.6",
        "2.7": "2.7",
        "2.8": "2.8",
        "2.9": "2.9",
        "3.0": "3.0",
        "3.1": "3.1",
        "3.2": "3.2",
        "0.4dev" : "0.4",
        "0.5dev" : "0.5",
        "0.6dev" : "0.6",
        "0.7dev" : "0.7",
        "1.0dev" : "1.0",
        "1.1dev" : "1.1",
        "2.0dev" : "2.0",
        "2.1dev" : "2.1",
        "2.2dev" : "2.2",
        "2.3dev" : "2.3",
        "2.4dev" : "2.4",
        "2.5dev" : "2.5",
        "2.6dev" : "2.6",
        "2.7dev" : "2.7",
        "2.8dev" : "2.8",
        "2.9dev" : "2.9",
        "3.0dev" : "3.0",
        "3.1dev" : "3.1",
        "3.2dev" : "3.2",
        "3.3dev" : "unpackaged"
    }

    /******** Editor settings (persisted per-browser in localStorage) ***********/

    function getEditorSettings() {
        try { return JSON.parse(localStorage.getItem('editorSettings')) || {} }
        catch (err) { return {} }
    }
    function saveEditorSetting(name, value) {
        var settings = getEditorSettings()
        settings[name] = value
        try { localStorage.setItem('editorSettings', JSON.stringify(settings)) }
        catch (err) {} // e.g. private browsing mode; setting just won't persist
    }

    /******** Functions to talk to the API on the server ***********/
    
    var encode = encodeURIComponent
    var decode = decodeURIComponent
    
    var LIST = ""
    function apiError(message) {
        alert(message)
    }
    function apiURL( route ) {
        if (route.login !== undefined)
            return 'api/login'
        if (route.user !== undefined) {
            var u = "api/user/" + encode(route.user)  // user might be LIST, to get the list
            if (route.folder !== undefined) {
                u += "/folder/" + encode(route.folder)  // folder might be LIST, to get the list
                if (route.program !== undefined) {
                    u += "/program/" + encode(route.program)  // program might be LIST, to get the list
                    if (route.option !== undefined) {
                    	u += "/option/" + route.option
                    	if (route.oldfolder !== undefined) {
                    		u += "/oldfolder/" + route.oldfolder
                    		if (route.oldprogram !== undefined) {
                    			u += "/oldprogram/" + route.oldprogram
                    		}
                    	}
                    }
                }
            }
            return u
        } 
        else {
            (route)
            throw new Error("Unknown API route")
        }
    }
    function apiGet(route, callback, onError) {
        var url = apiURL(route)
        $.ajax({
            type: 'GET',
            url: url,
            dataType: 'json',
            success: callback,
            error: function (xhr, message, exc) {
                apiError("API GET" + message + " getting " + url + ": " + exc)
                if (onError) onError()
            }
        })
    }
    function apiPut(route, data, callback, onError) {  // onError, if given, replaces the alert
        var url = apiURL(route)
        $.ajax({
            type: 'PUT',
            url: url,
            data: { 'program': JSON.stringify(data) },
            headers: { 'X-CSRF-Token': loginStatus.secret },
            dataType: 'text',  // actually nothing?
            success: callback,
            error: function (xhr, message, exc) {
                if (onError) onError()
                else apiError("API " + message + " saving " + url + ": " + exc)
            }
        })
    }
    function apiDelete(route, callback) {
        var url = apiURL(route)
        $.ajax({
            type: 'DELETE',
            url: url,
            headers: { 'X-CSRF-Token': loginStatus.secret },
            dataType: 'text',
            success: callback,
            error: function (xhr, message, exc) {
                apiError("API " + message + " deleting " + url + ": " + exc)
            }
        })
    }
    function apiCopy(route, callback) { // copy or rename
    	// route = /api/user/username/folder/foldername/program/programname/option/copy or rename/
    	//    oldfolder/oldfoldername/oldprogram/oldprogramname
    	var url = apiURL(route)
        $.ajax({
            type: 'PUT',
            url: url,
            headers: { 'X-CSRF-Token': loginStatus.secret },
            success: callback,
            error: function (xhr, message, exc) {
                apiError("API " + message + " copy or rename " + url + ": " + exc)
            }
        })
    }
    function apiDownload(route, callback) { 
    	// route = /api/user/username/folder/foldername/program/programname/option/download
    	// Slight modifications here and in api.py could handle options other than download
    	var url = apiURL(route)
        $.ajax({
            type: 'GET',
            url: url,
            success: callback,
            error: function (xhr, message, exc) {
                apiError("API " + message + " downloading " + url + ": " + exc)
            }
        })
    }
    
    function apiExists(route, callback) {
        var url = apiURL(route)
        $.ajax({
            type: 'GET',
            url: url,
            dataType: 'json',
            success: function() { callback(true) },
            error: function (xhr, message, exc) {
                if (xhr.status == 404) 
                    callback(false)
                else
                    apiError("API Exists " + message + " getting " + url + ": " + exc)
            }
        })
    }
    var folderList = null
    function getFolderList(username, callback) {
        if (folderList) callback(folderList)
        apiGet({user:username, folder:LIST}, function (nfl) { folderList = nfl; callback(nfl); })
    }
    function saver(uri, getProgramSource, setStatus) {
        var saveTimeout = null
        var saving = false
        var savingSource = getProgramSource()
        var saveDelay
        var onSavedCallback, onFailedCallback
        var retryDelay = 5000

        function saveNow() {
            if (saveTimeout) { clearTimeout(saveTimeout); saveTimeout = null; }
            if (saving) return
            saving = true
            savingSource = getProgramSource()
            var save = { 
                source: savingSource
                //description: ""  // not currently used
            }

            // description is not currently used
            //var descriptionCommentMatch = savingSource.match(/^(?:GlowScript.*\r?\n|#.*\r?\n|\r?\n)*\/\*([^\x00]*?)\*\//)
            //if (descriptionCommentMatch) save.description = descriptionCommentMatch[1]

            setStatus("Saving...")
            apiPut(uri, save, saved, failed)
        }

        function saved() {
            saving = false
            // If there's been another change, do another delayed save
            if (getProgramSource() !== savingSource)
                saveAfter(saveDelay, onSavedCallback, onFailedCallback)
            else {
                setStatus("Saved")
                if (onSavedCallback) onSavedCallback()
            }
        }

        function failed() {
            // Without this, one failed save would leave "saving" set and nothing would be saved again.
            saving = false
            savingSource = null // what the server has is unknown, so the next save must be sent
            if (onFailedCallback) {
                var callback = onFailedCallback
                onSavedCallback = onFailedCallback = undefined
                setStatus("Not saved")
                callback()
            } else {
                setStatus("Not saved; trying again")
                if (saveTimeout) clearTimeout(saveTimeout)
                saveTimeout = setTimeout(saveNow, retryDelay)
            }
        }

        function saveAfter(ms, onSaved, onFailed) {
            if (!saving && getProgramSource() === savingSource) {
                if (onSaved) onSaved()
                return
            }

            setStatus("Modified")
            saveDelay = ms
            onSavedCallback = onSaved
            onFailedCallback = onFailed
            if (saveTimeout) clearTimeout(saveTimeout)
            saveTimeout = setTimeout(saveNow, saveDelay)
        }

        return saveAfter
    }
    var loginStatus = window.loginStatus = { 'state': 'checking' }
    // For now, we need to get login status before doing anything else.  Ideally we would
    // do this in parallel with loading other page information, but not display pages that
    // care about login status until this is ready.
    onNavigate.on( getLoginStatus )
    function getLoginStatus( cb ) {
        apiGet({login:1}, function(stat) {
            if (stat === null) { setTimeout(function () { getLoginStatus(cb) }, 250); return }
            onLoginStatusChange(stat)
            cb() 
        }, function () { // check again at the next navigation
            onNavigate.on( getLoginStatus )
            leaving = false
        })
    }
    function onLoginStatusChange(stat) {
        // Startup sequence: Call onhashchange, which executes onNavigate.trigger, 
        // which calls getLoginStatus due to onNavigate.on( getLoginStatus ),
        // which calls onLoginStatusChange with one of these two arguments:
        // stat = {state: "not_logged_in", login_url: "/_ah/login?continue=http%3A//localhost%3A8080/%23/action/loggedin"}
        // stat = {username: "test", state: "logged_in", secret: "qwie9Mnddk0zYnz3Qxov7g==", 
        //              logout_url: "/_ah/login?continue=http%3A//localhost%3A8080/%23/action/loggedout&action=Logout"}
        if (stat === null) {  // Apparently timing issues can lead to stat === null at startup
            stat = {'state': 'checking'}
            window.onhashchange() // try again
        }
        loginStatus = stat
        if (loginStatus.username) loginStatus.username = decode(loginStatus.username)

        var $userstatus = $(".userstatus")
        $userstatus.addClass("template")

        var $activestatus = $userstatus.filter("." + loginStatus.state)
        $activestatus.removeClass("template")

        // For now, we use the login and logout urls directly (we don't frame them or anything).  After signing in/out, they
        // redirect back to /#/action/something, and the actionPage handler below will pop state back to this page (which will
        // be reloaded)
        
        if (loginStatus.state == "not_logged_in") {
            $activestatus.find(".signin").prop("href", loginStatus.login_url)
            //click(function (ev) { tryLogin(); ev.preventDefault(); return false; })
        }
        else if (loginStatus.state == "logged_in") {
            $activestatus.find(".signout").prop("href", loginStatus.logout_url)
            $activestatus.find(".signedin_user").text(loginStatus.username)
            $activestatus.find(".signedin_user_link").prop( "href", unroute({page:"user", user:loginStatus.username}) )
        }
        else if (loginStatus.state == "new_user") {
            var $dialog = $("#newUser-dialog").clone().removeClass("template")
            var $name = $dialog.find('input[name="name"]')

            // Real-time validation for the name field
            var changeTimeout
            $name.on('textchange', function (event, previousText) {
                $dialog.siblings('.ui-dialog-buttonpane').find("button:eq(0)").button("disable")
                $name.removeClass("ui-state-error")
                $dialog.find(".validateTips").text("").removeClass("ui-state-highlight")
                clearTimeout(changeTimeout)
                function err(msg) {
                    $name.addClass("ui-state-error")
                    $dialog.find(".validateTips").text(msg).addClass("ui-state-highlight")
                }
                var val = $name.val()
                if (val == "")
                    err("You must specify a name.")
                // Instead of listing what characters are not legal, list those that are.
                // else if (!val.match(new RegExp("^[^/@<>&%]+$"))) // old scheme
                else if (val.match(new RegExp("[^a-z^A-Z^0-9^\x20^\x2d^\x2e^\x5f]")))
                    err( "Name must contain only letters, digits, spaces, hyphens, periods, or underscores." )
                else
                    changeTimeout = setTimeout( function() {
                        if ($name.val() != val) return;
                        apiExists( {user:val}, function( isPresent ) {
                            if (val != $name.val()) return
                            if (isPresent) err("This name is already in use.")
                            else $dialog.siblings('.ui-dialog-buttonpane').find("button:eq(0)").button("enable")
                        })
                    }, 500)
            })

            $name.val(loginStatus.suggested_name)
            $name.trigger("textchange")

            $dialog.dialog({
                width: 300,
                modal: true,
                autoOpen: true,
                buttons: {
                    "OK": function () {
                        var $this = $(this)
                        var name = $name.val()
                        apiExists( {user:name}, function( isPresent ) {
                            if (!isPresent) {
                                apiPut( {user:name}, {}, function (stat) {
                                    $this.dialog("close")
                                    apiGet( {login:1}, function(stat) {
                                        onLoginStatusChange(stat)
                                    })
                                })
                            } else {
                                alert("This name is already in use.")
                            }
                        })
                    },
                    //"Cancel": function () { $(this).dialog("close"); }
                },
                close: function () { }
            }).submit(function(ev){
                var $button = $dialog.siblings('.ui-dialog-buttonpane').find("button:eq(0)")
                if (!$button.prop("disabled")) $button.click()
                ev.preventDefault()
                return false
            })
        }
    }

    /********** Router *********/

    function router() {
        // This takes the "virtual url" from the hash portion of window.location and turns it into a "route" structure, e.g.
        //   { page:"edit", user:"Me", folder:"My Programs", program:"Some Program" }

        // For readability, our virtual urls are escaped in a nonstandard way.  Spaces are represented by _, and slashes
        //   are not representable (even escaped).  % and _ are escaped using percent encoding.  Non-ascii characters are NOT escaped.
    	// Later (2014?): There were problems with this scheme, and now spaces etc. are not allowed in names of entities.
    	
    	var h = (location.hash || "#").substr(1)

        var components = h.split("/")
        for(var i=0; i<components.length; i++) {
            components[i] = decode( components[i].replace(/_/g, " ") )
            if (components[i].indexOf("/") >= 0)
                return { page: "error", error: "404 Not Found.  The URL appears to be incorrect." }
        }
        h = components.join("/")

        var m
        if (h == "" || h == "/") return { page: "welcome" }
        m = h.match(new RegExp("/user/([^/]+)/folder/([^/]+)/program/([^/]+)/edit$"))
        if (m) return { page: "edit", user: m[1], folder: m[2], program: m[3] }
        
        m = h.match(new RegExp("/user/([^/]+)/folder/([^/]+)/program/([^/]+)/loadURL/(.+)$"))
        if (m) return { page: "load", user: m[1], folder: m[2], program: m[3], loadURL: m[4]}
        
        m = h.match(new RegExp("/user/([^/]+)/folder/([^/]+)/program/([^/]+)/share$"))
        if (m) return { page: "share", user: m[1], folder: m[2], program: m[3] }
        m = h.match(new RegExp("/user/([^/]+)/folder/([^/]+)/program/([^/]+)/option/([^/]+)"))
        if (m) return { page: m[4], user: m[1], folder: m[2], program: m[3], option:m[4] }
        m = h.match(new RegExp("/user/([^/]+)/folder/([^/]+)/program/([^/]+)$"))
        if (m) return { page: "run", user: m[1], folder: m[2], program: m[3] }
        m = h.match(new RegExp("/user/([^/]+)/folder/([^/]+)/$"))
        if (m) return { page: "folder", user: m[1], folder: m[2] }
        m = h.match(new RegExp("/user/([^/]+)/$"))
        if (m) return { page: "user", user: m[1] }
        m = h.match(new RegExp("/action/([^/]+)$"))
        if (m) return { page: "action", action: m[1] }
        return { page: "error", error: "404 Not Found.  The URL appears to be incorrect." }
    }
    function unroute(route, ext) {
        // Reverses what router() does, returning a URI (starting with #)
        if (ext) route = $.extend({}, route, ext)
        var h = "#/"
        if (route.page == "welcome") return h
        if (route.page == "action") return h+e(route.action)
        if (route.user) {
            h += "user/" + e(route.user) + "/"
            if (route.page == "user") return h
            if (route.folder) {
                h += "folder/" + e(route.folder) + "/"
                if (route.page == "folder") return h
                if (route.program) {
                    h += "program/" + e(route.program)
                    if (route.page == "run") return h
                    if (route.page == "downloadFolder") return h + "/option/" + e(route.page)
                    if (route.page == "downloadHTML") return h + "/option/" + e(route.page)
                    if (route.page == "downloadProgram") return h + "/option/" + e(route.page)
                    if (route.page == "share" || route.page == "edit") return h + "/" + e(route.page)
                }
            }
        }
        (route)
        throw new Error("unroute: Invalid route")

        function e(str) {
            return str.replace(/%/g,"%25").replace(/_/g,"%5f").replace(/ /g,"_")
        }
    }
    var pages = {}
    function navigate(uri) {
        if (uri.page) uri = unroute(uri)
        if (window.history.pushState)
            window.history.pushState(null, null, uri)
        else
            window.location = uri
        window.onhashchange()
    }
    function redirect(uri) {
        if (uri.page) uri = unroute(uri)
        if (window.history.replaceState)
            window.history.replaceState(null, null, uri)
        else
            window.location = uri
        window.onhashchange()
    }
    window.ideNavigate = navigate
    var navigatingTo = null
    var leaving = false // true while waiting for the current page (e.g. for its last save)
    var pageNumber = 0  // changes whenever a page is opened, so late replies can tell that they are stale
    window.onhashchange = function () {
        navigatingTo = router()
        if (leaving) return // when the current page is ready, we go to the latest destination
        leaving = true
        onNavigate.trigger( function() {
            leaving = false
            pageNumber++
            pages[ navigatingTo.page ]( navigatingTo )
        } )
    }
    function whenMonacoReady(callback) { // its modules load asynchronously, after this file runs
        if (window.monaco) callback()
        else window.require(['vs/editor/editor.main'], function () { callback() })
    }
    // Leave an editor only when its text is saved, or the user agrees to lose the changes.
    function leaveEditor(save, editRoute, close) {
        onNavigate.on(function leave(cb) {
            save(0, function () { close(); cb() }, function () {
                if (confirm("Your latest changes could not be saved.\n\nOK: leave this page and lose them.\nCancel: stay here, so you can copy your program or try again.")) {
                    close()
                    cb()
                } else {
                    window.history.replaceState(null, null, unroute(editRoute))
                    leaving = false
                    onNavigate.on(leave)
                    save(1000)
                }
            })
        })
    }

    var d = new Date()
    var hour_offset = d.getTimezoneOffset()/60
    var minute_offset, f
    if (hour_offset >= 0) {
        f = Math.floor(hour_offset)
    } else {
        f = -Math.floor(-hour_offset)
    }
    minute_offset = 60*(hour_offset - f)
    hour_offset = f
    
    function date_to_string(t) {
    	if (t != 'None') {
        	// prog.datetime is UTC; here we convert to local time for display purposes
        	var patt = new RegExp('(\\d*)-(\\d*)-(\\d*)\\s(\\d*):(\\d*):(\\d*[.]*\\d*)')
            var m = patt.exec(t)
        	var year = Number(m[1])
        	var month = Number(m[2])
        	var day = Number(m[3])
        	var hour = Number(m[4])
        	var minute = Number(m[5])
        	var second = Math.floor(Number(m[6]))
        	
        	d.setUTCSeconds(second)
        	d.setUTCMinutes(minute-minute_offset)
        	d.setUTCHours(hour-hour_offset) // UTC to local time
        	d.setUTCDate(day)
        	d.setUTCMonth(month-1) // JavaScript numbers months starting at zero
        	d.setUTCFullYear(year)        	
        	
        	year = d.getUTCFullYear()
        	month = Number(d.getUTCMonth())+1 // restore original 1-12 month number
        	day = d.getUTCDate()
        	hour = d.getUTCHours()
        	minute = d.getUTCMinutes()
        	second = d.getUTCSeconds()
        	if (month < 10) month = '0'+month
        	if (day < 10) day = '0'+day
        	if (hour < 10) hour = '0'+hour
        	if (minute < 10) minute = '0'+minute
        	if (second < 10) second = '0'+second
        	t = year+'/'+month+'/'+day+' '+hour+':'+minute+':'+second
        } else t = 'Before 2018'
        return t
    }

    /********** Pages **********/
    // Each of these replaces pageBody with the contents of a page
    var embedHTML // The JavaScript code generated at pages.share
    var pageBody = $("#ajaxBody")
    pages.redirect = function(route) { redirect(route.target) }
    pages.error = function(route) {
        pageBody.html($("<p/>").addClass("errorText").text(route.error))
    }
    pages.welcome = function(route) {
        var $page = $(".welcomePage.template").clone().removeClass("template")
        pageBody.html($page)
    }
    pages.user = function(route) {
        // Redirect to a default folder.  For now, this is the first folder in the list of folders for the user
        apiGet( {user:route.user, folder:LIST}, function (data) {
            route.folder = decode(data.folders[0])
            route.page = "folder"
            redirect( route )
        })
    }
    pages.action = function(route) {
        redirect( {page: "welcome"} )
    }
    pages.downloadFolder = function(route) { // Currently the only program option is download (download a program to user computer) // Currently the only program option is download (download a program to user computer)
        apiDownload( {user:route.user, folder:route.folder, program:'program', option:'downloadFolder'}, function(ret) {
    		window.location = apiURL(route) // this sends the file to the user's download folder
        	navigate(unroute(route, {page:"folder"})) // return to (stay on) folder page
        })
    }

    pages.folder = function (route) {
        let username = route.user, folder = route.folder
        let isWritable = route.user === loginStatus.username
        if (disable_writes) isWritable = false

        let page = $(".folderPage.template").clone().removeClass("template")
        let programTemplate = page.find(".program.template")
        let programUpdownTemplate = page.find(".up-down.template")
        let programDetailsTemplate = page.find(".program-details.template")
        let folderTemplate = page.find(".folderListItem.template")

        if (!isWritable) {
            page.find(".folder-public.button").addClass("template")
            page.find(".program-new.button").addClass("template")
            page.find(".folder-new-tab").addClass("template")
        }

    	page.find(".username").text(username) // + ", IDE jQuery ver. " + jQuery.fn.jquery) // To show IDE jQuery version number at top of IDE during run.
        page.find(".foldername").text(folder)
        page.find(".folder-download.button").prop("href", unroute({page:"downloadFolder", user:username, program:'program', folder:folder}))
        pageBody.html(page)

        function folderPublicPrivate(templ, name, pub, action) { // dialog for toggling folder to be PUBLIC or PRIVATE
            let title = pub ? 'PRIVATE' : 'PUBLIC'
            let $dialog = $(templ).clone().removeClass("template")
            $dialog.find(".public-private").text(title)
            $dialog.dialog({
                width: "300px",
                modal: true,
                autoOpen: true,
                buttons: {
                    "Yes": function () {
                        $(this).dialog("close")
                        action()
                    },
                    "Cancel": function () { $(this).dialog("close") }
                }
            }).submit(function(ev){
                let $button = $dialog.siblings('.ui-dialog-buttonpane').find("button:eq(0)")
                if (!$button.prop("disabled")) $button.click()
                ev.preventDefault()
                return false
            })
            return false
        }

        function createDialog( templ, doCreate ) {
            // dialog for creating a new program (temp1 == '#prog-new-dialog') or a new folder (temp1 == '#folder-new-dialog')
            var $dialog = $(templ).clone().removeClass("template")
            $dialog.dialog({
                width: 300,
                resizable: false,
                modal: true,
                autoOpen: true,
                buttons: {
                    "Create": function () {
                        doCreate($(this))
                        $(this).dialog("close")
                    },
                    "Cancel": function () { $(this).dialog("close") }
                },
                close: function () {  }
            }).submit(function(ev){
                var $button = $dialog.siblings('.ui-dialog-buttonpane').find("button:eq(0)")
                if (!$button.prop("disabled")) $button.click()
                ev.preventDefault()
                return false
            })
        }
    	
        function copyOrRename(dialog, oldfolder, oldname) { // copy or rename a program
            renameDialog(dialog, oldname, function($dlg) {
                var newname = $dlg.find('input[name="name"]').val()
                newname = newname.replace(/ /g,'') // There are problems with spaces or underscores in names
                newname = newname.replace(/_/g,'')
                var newfolder = oldfolder
                var folder_name = newname.split('/')
                if (folder_name.length == 2) {
                	newfolder = folder_name[0]
                	newname = folder_name[1]
                } else if (folder_name.length > 2) {
                	alert(newname+' is not a legal program name')
                	return false
                }
                if (newfolder === oldfolder && newname === oldname) return false // no change
                var ok = ( newfolder in set_of_folders )
                if (!ok) alert('There is no folder named "'+newfolder+'"')
                else {
                	// check whether there already exists newfolder/newname
                	apiGet( {user:username, folder:newfolder, program:LIST}, function (data) {
                		for (var pi=0; pi<data.programs.length; pi++) {
                			if (data.programs[pi].name === newname) {
                				ok = false
                				break
                			}
                		}
                        if (!ok) alert("The program "+newfolder+'/'+newname+" already exists.")
                        else { // At this point we know that newfolder/newname is an okay destination for the renaming
                        	var option = 'copy'
                        	if (dialog == "#prog-rename-dialog") option = 'rename'
                        	apiCopy({user:username, folder:newfolder, program:newname,
                        		option:option, oldfolder:oldfolder, oldprogram:oldname}, 
                        		function () {
                        			navigate({page: "folder", user:username, folder:oldfolder})
	                        })
                        }
                	})
                }
            })
            return false
        }
        
        function renameDialog( dialog, oldname, doRename ) {
        	// dialog for renaming/copying a program (can include moving to another folder)
        	var args =	{
        		width: 300,
                resizable: false,
                modal: true,
                autoOpen: true,
                close: function () {  }
        		}
        	if (dialog == "#prog-copy-dialog") {
                args.buttons = {
                    "Copy": function () {
                        doRename($(this))
                        $(this).dialog("close")
                    }
                }
        	} else {
                args.buttons = {
                    "Rename": function () {
                        doRename($(this))
                        $(this).dialog("close")
                    }
                }
        	}
        	args.buttons["Cancel"] = function () { $(this).dialog("close") }
        	var $dialog = $(dialog).clone().removeClass("template")
            $dialog.find(".name").text(oldname)
            if (dialog == "#prog-copy-dialog")
            	$dialog.find(".copy-default").val(oldname)
            else
            	$dialog.find(".rename-default").val(oldname)
            $dialog.dialog(args).submit(function(ev){
                var $button = $dialog.siblings('.ui-dialog-buttonpane').find("button:eq(0)")
                if (!$button.prop("disabled")) $button.click()
                ev.preventDefault()
                return false
            })
    	}

        function delProgramOrFolder(templ, name, action) { // dialog for deleting a program or folder (folder must be empty to delete a folder)
            var $dialog = $(templ).clone().removeClass("template")
            if (!name) return
            $dialog.find(".name").text(name)
            $dialog.dialog({
                width: "300px",
                modal: true,
                autoOpen: true,
                buttons: {
                    "Delete": function () {
                        $(this).dialog("close")
                        action()
                    },
                    "Cancel": function () { $(this).dialog("close") }
                }
            }).submit(function(ev){
                var $button = $dialog.siblings('.ui-dialog-buttonpane').find("button:eq(0)")
                if (!$button.prop("disabled")) $button.click()
                ev.preventDefault()
                return false
            })
            return false
        }

        page.find(".folder-new").click(function (ev) { // create a new folder
            ev.preventDefault()
            createDialog("#folder-new-dialog", function($dlg) {
                var name = $dlg.find('input[name="name"]').val()
                if (name == 'Add Folder') return false
                name = name.replace(/ /g,'') // There are problems with spaces or underscores in names
                name = name.replace(/_/g,'')
                var temp = name.search(':')
                if (temp >= 0) {
                	alert('A folder name cannot contain ":".')
                	return false
                }
                temp = name.split('/')
                if (temp.length > 1) {
                	alert('A folder name cannot contain "/".')
                	return false
                }
                if (name in set_of_folders) {
                    alert('There already exists a folder named "'+name+'"')
                    return false
                }
                var p = $dlg.find('input[name="isPublic"]').is(":checked") // true is checked, which means public
                apiPut({user:username, folder:name}, {public:p}, function () {
                    navigate( {page:"folder", user:username, folder:name} )
                })
            })
            return false
        })

        page.find(".folder-delete").click(function (ev) { // delete a folder (must be an empty folder)
            ev.preventDefault()
            return delProgramOrFolder("#folder-delete-dialog", folder, function() {
                apiDelete( {user:username, folder:folder}, function () {
                    navigate( {page:"user", user:username} )                
                })                
            })
        })

        page.find(".program-new").click(function (ev) { // create a new program
            ev.preventDefault()
            createDialog("#prog-new-dialog", function($dlg) {
                var name = $dlg.find('input[name="name"]').val()
                name = name.replace(/ /g,'') // There are problems with spaces or underscores in names
                name = name.replace(/_/g,'')
                var temp = name.search(':')
                if (temp >= 0) {
                	alert('A program name cannot contain ":".')
                	return false
                }
                temp = name.split('/')
                if (temp.length > 1) {
                	alert('A program name cannot contain "/".')
                	return false
                }
                var ok = true
                apiGet( {user:username, folder:folder, program:LIST}, function (data) {
                    for (var pi=0; pi<data.programs.length; pi++) {
                        if (data.programs[pi].name === name) {
                            ok = false
                            alert('There already exists a program named "'+name+'"')
                            break
                        }
                    }
                    if (ok) {
                        apiPut({user:username, folder:folder, program:name}, { source: parseVersionHeader.defaultHeader+"\n" }, function () {
                            navigate({page:"edit", user:username, folder:folder, program:name})
                        })
                    }
                })
            })
            return false
        })        

        page.find(".folder-public").click(function(ev) { // toggle PUBLIC/PRIVATE for a folder
            ev.preventDefault()
            let pub = set_of_folders[folder]
            return folderPublicPrivate("#public-dialog", folder, pub, function() {
                apiPut({user:username, folder:folder}, {public:!pub}, function () {
                    navigate( {page:"folder", user:username, folder:folder} )
                })
            })
        })

        page.find(".folder-listing").click(function(ev) { // toggle Icons/List for a folder
            ev.preventDefault()
            window.icons = !window.icons
            navigate({page: "folder", user:username, folder:folder})
        })

        // Get a list of folders.  May return multiple times if list is updated
        var set_of_folders = {} // {folder_name : isPublic, ..... }
        getFolderList(username, function (data) {
            page.find(".folderList > .templated").remove()
            var before = folderTemplate.next()
            var folders = data.folders
            var publics = data.publics
            for (var i = 0; i < folders.length; i++) {
                var h = folderTemplate.clone().removeClass("template").addClass("templated")
                var name = decode(folders[i])
                set_of_folders[name] = publics[i]
                if (name == folder) h.addClass("ui-tabs-active").addClass("ui-state-active")
                h.find(".folder-name").text(name).prop("href", unroute({page:"folder", user:username, folder:name}))
                h.insertBefore(before)
            }
            var s = "PRIVATE"
            var pub = set_of_folders[folder] // will be null if folder predates the PRIVATE option
            if (pub === null || pub === true) s = "PUBLIC"
            page.find(".folder-public.button").text(s)
            s = window.icons ? "Icons" : "List"
            page.find(".folder-listing").text(s)
        })
        	
        // Get a list of programs from the server
        apiGet( {user:username, folder:folder, program:LIST}, function (data) {
        	if ("error" in data)
        		alert(data.error)
        	else {
                let progList = page.find(".programs")
                let programs = data.programs // sent from server, an alphabetized list of objects: {name, datetime, snapshot}

                if (programs.length == 0) {
                    page.find(".folder-download.button").addClass("template")
                    if (isWritable) page.find(".folder-delete").removeClass("template")
                    else page.find(".folder-delete").addClass("template")
                } else page.find(".folder-download.button").prop("href", unroute({page:"downloadFolder", user:username, program:'program', folder:folder}))

                if (!window.icons) { // List, ordered by name or date
                    page.find(".prog-separator").html('<br>') // need extra <br> with ordered list

                    // Set up names that looks like this: {AtomicSolid:0, Billboarding:1, BinaryStar:2, Bounce:3}
                    // This is used to access the position in the programs list of {name, datetime, snapshot}
                    let namelinks = {}
                    let names = []
                    let i = 0
                    for (const pr of programs) {
                        if (pr.datetime == 'None') pr.datetime = '2017-01-02 00:00:00.000000'
                        namelinks[pr.name] = i // tie location in programs to the program name
                        names.push(i)
                        i++
                    }
                    let inverse_names = []
                    for (let n=names.length-1; n>=0; n--) inverse_names.push(names[n])

                    // Set up datetimes whose entries look like this: '2020-10-22 15:46:30.101000?AtomicSolid'.
                    // These entries are sorted to time-order the programs.
                    let datetimes = []
                    for (const pr of programs) datetimes.push(pr.datetime+'?'+pr.name)
                    datetimes.sort() // now ordered oldest to newest
                    let dates = [] // oldest to newest program; index into programs
                    for (const pr of datetimes) {
                        let q = pr.indexOf('?')
                        dates.push(namelinks[pr.slice(q+1)]) // programs ordered oldest to newest
                    }
                    let inverse_dates = [] // newest to oldest program; index into programs
                    for (let n=dates.length-1; n>=0; n--) inverse_dates.push(dates[n])

                    let p = programUpdownTemplate.clone().removeClass("template")
                    let listing
                    if (window.names == 'down') {
                        p.find(".updown-names").text('Names ˅') // up/down markers:  ˄   ˅
                        listing = names
                    } else if (window.names == 'up') {
                        p.find(".updown-names").text('Names ˄')
                        listing = inverse_names
                    } else if (window.names == '') {
                        p.find(".updown-names").text('Names')
                    }
                    if (window.dates == 'down') {
                        p.find(".updown-dates").text('Dates ˅')
                        listing = dates
                    } else if (window.dates == 'up') {
                        p.find(".updown-dates").text('Dates ˄')
                        listing = inverse_dates
                    } else if (window.dates == '') {
                        p.find(".updown-dates").text('Dates')
                    }
                    
                    p.find(".updown-names.button").click(function (ev) { // toggle sorting of program names
                        ev.preventDefault()
                        if (window.names == 'down') {
                            window.names = 'up'
                        } else if (window.names == 'up' || window.dates != '') {
                            window.names = 'down'
                            window.dates = ''
                        }
                        navigate(unroute(route, {page:"folder"})) // return to (stay on) folder page
                    })
                    
                    p.find(".updown-dates.button").click(function (ev) { // toggle sorting of program last-edited dates
                        ev.preventDefault()
                        if (window.dates == 'down') {
                            window.dates = 'up'
                        } else if (window.dates == 'up' || window.names != '') {
                            window.dates = 'down'
                            window.names = ''
                        }
                        navigate(unroute(route, {page:"folder"})) // return to (stay on) folder page
                    })

                    progList.append(p)
                    
                    for (const i of listing) {
                        let prog = programs[i]
                        p = programDetailsTemplate.clone().removeClass("template")
                        let name = decode(prog.name)
                        let proute = { user:username, folder:folder, program:name }
                        p.find(".prog-details-run.button").prop("href", unroute(proute, {page:"run"}))
                        p.find(".prog-details-name").text(name)
                        p.find(".prog-details-name.button").prop("href", unroute(proute, {page:"edit"}))
                        let td = date_to_string(prog.datetime) // format 2017-12-21 11:25:31.776000, or 'None'; this is UTC time; needs adjusting to display local time
                        let minute = td.slice(-5,-3)
                        p.find(".prog-details-datetime").text(td.slice(0,-5)+minute) // ignore the seconds
        
                        if (!isWritable) {
                            p.find(".prog-details-copy.button").addClass("template")
                            p.find(".prog-details-rename.button").addClass("template")
                            p.find(".prog-details-delete.button").addClass("template")
                        }
                        
                        p.find(".prog-details-copy.button").click(function (ev) { // COPY a file (can specify folder/file to move to different folder)
                            ev.preventDefault()
                            copyOrRename("#prog-copy-dialog", folder, name)
                        })
                        
                        p.find(".prog-details-rename.button").click(function (ev) { // RENAME a file (can specify folder/file to move to different folder)
                            ev.preventDefault()
                            copyOrRename("#prog-rename-dialog", folder, name)
                        })
                        
                        p.find(".prog-details-delete.button").click(function (ev) { 
                            ev.preventDefault()
                            return delProgramOrFolder("#prog-delete-dialog", name, function() {
                                apiDelete( {user:username, folder:folder, program: name}, function () {
                                    navigate({page: "folder", user:username, folder:folder})
                                })
                            })
                        })
                        progList.append(p)
                    }
                } else {// "Classic" icon-based listing of programs
                    for (const prog of programs) { 
                        let p = programTemplate.clone().removeClass("template")
                        let name = decode(prog.name)
                        let proute = { user:username, folder:folder, program:name }
                        p.find(".prog-name").text(name)
                        let td = date_to_string(prog.datetime) // format 2017-12-21 11:25:31.776000, or 'None'; this is UTC time; needs adjusting to display local time
                        p.find(".prog-datetime").text(td)
                        p.find(".prog-run.button").prop("href", unroute(proute, {page:"run"}))
                        p.find(".prog-edit.button").prop("href", unroute(proute, {page:"edit"}))
        
                        if (!isWritable) {
                            p.find(".prog-edit.button").text("View")
                            p.find(".prog-copy.button").addClass("template")
                            p.find(".prog-rename.button").addClass("template")
                            p.find(".prog-delete.button").addClass("template")
                        }
                        
                        p.find(".prog-copy.button").click(function (ev) { // COPY a file (can specify folder/file to move to different folder)
                            ev.preventDefault()
                            copyOrRename("#prog-copy-dialog", folder, name)
                        })
                        
                        p.find(".prog-rename.button").click(function (ev) { // RENAME a file (can specify folder/file to move to different folder)
                            ev.preventDefault()
                            copyOrRename("#prog-rename-dialog", folder, name)
                        })
                        
                        p.find(".prog-delete.button").click(function (ev) { 
                            ev.preventDefault()
                            return delProgramOrFolder("#prog-delete-dialog", name, function() {
                                apiDelete( {user:username, folder:folder, program: name}, function () {
                                    navigate({page: "folder", user:username, folder:folder})
                                })
                            })
                        })
                        if (prog.screenshot) {
                            p.find(".prog-screenshot").prop("src", prog.screenshot)
                            p.find(".prog-screenshot").click(function (ev) {
                                ev.preventDefault()
                                window.location.href = unroute(proute, {page:"run"})
                            })
                        }
                        progList.append(p)
                    }
                }
            }
        })
    }
    pages.run = function(route) {
        try {
            var username = route.user, folder = route.folder, program = route.program
            var isWritable = route.user === loginStatus.username
            if (disable_writes) isWritable = false

            var page = $(".runPage.template").clone().removeClass("template")
            page.find("a.username").prop("href", unroute(route, {page:"user"}))
            page.find(".username").text(username)
            page.find(".foldername").text(folder)
            page.find(".programname").text(program) // + ", IDE jQuery ver. " + jQuery.fn.jquery) // To show IDE jQuery version number at top of IDE during run.
            page.find(".prog-edit.button").prop("href", unroute(route, {page:"edit"}))
            if (isWritable) page.find(".prog-edit.button").text('Edit this program')
            else page.find(".prog-edit.button").text('View this program')
            pageBody.html(page)

            // Validate that the browser supports Object.defineProperty (not ie8)
            Object.defineProperty({}, "foo", {get: function() { return "bar" }})


            var ready = false
            var untrusted_frame = page.find("iframe.untrusted-frame")
            var unsentMessages = []
            $(window).on("message", receiveMessage)
            $(document).keydown( sendEvent )
            $(document).keyup( sendEvent )

            onNavigate.on(function (cb) {
                $(document).off( "keydown", sendEvent )
                $(document).off( "keyup", sendEvent )
                $(window).off("message", receiveMessage)
                cb() 
            })

            var $dialog = null
            onNavigate.on( checkDialog )

            var haveScreenshot = true
            apiGet( {user:username, folder:folder, program:program}, function (progData) {
            	if ("error" in progData) {
            		alert(progData.error)
            	} else {
	                var header = parseVersionHeader( progData.source )
	                if (header.ok) {
                        if (header.wasm && Number(header.version) < 3.2) {
                            if ($dialog) $dialog.dialog("close")
                            $dialog = $("#program-error-dialog").clone().removeClass("template")
                                .find(".error-details").text("The wasm (Pyodide) option requires Web VPython 3.2 or later. Change the program's first line to:").end()
                                .find(".error-traceback").text("Web VPython 3.2 wasm").end()
                                .dialog({ width: "600px", autoOpen: true })
                            return
                        }
                        var untrusted_src = window.public_runner_guest_url
                        var guest_url = new URL(untrusted_src)
                        untrusted_origin = guest_url.origin
                        if (header.wasm) {
                            untrusted_src = window.public_wasm_guest_url
                            guest_url = new URL(untrusted_src)
                            untrusted_origin = guest_url.origin
                        }
                        untrusted_frame.prop("src", untrusted_src)  // Start loading the run script while we wait for the program...
                        page.find(".prog-datetime").text(date_to_string(progData.datetime))
	                    haveScreenshot = progData.screenshot != ""
	                    sendMessage(JSON.stringify({ program: header.source, version: header.version, lang: header.lang, wasm: header.wasm, unpackaged: header.unpackaged, autoscreenshot:isWritable && !haveScreenshot }))
	                } else {
	                    if ($dialog) $dialog.dialog("close")
	                    $dialog = $("#version-error-dialog").clone().removeClass("template")
	                        .find(".desired-version").text(parseVersionHeader.errorMessage).end()
	                        .dialog({ width: "600px", autoOpen: true });
	                }
            	}
            })
        } catch (err) {
            console.log('pages.run catch', err)
            window.console && console.log("Error: ", err)
            alert("There was an error trying to run the program.")
        }

        function checkDialog(cb) {
            if ($dialog) {
                if (navigatingTo.program !== program || navigatingTo.page == "run") {
                    $dialog.dialog("close")
                } else {
                    // Keep the dialog on this page, but check again at the next transition
                    onNavigate.on( checkDialog )
                }
            }
            cb()
        }

        function screenshot(ev) {
            sendMessage(JSON.stringify({ screenshot: true }))
            ev.preventDefault()
        }

        function sendEvent(ev) {
            // Forward some key events to the iframe, since otherwise it might not get them depending on focus
            // TODO: This is far from perfect.  The iframe receives many events twice, the right context menu is not blocked
            // when a right-spin drag begins inside the iframe but ends outside, not all event data is forwarded, etc.
            if (ev.type == "keydown" || ev.type == "keyup") ev = { type:ev.type, which:ev.which }
            else return;
            if (ready)
                sendMessage( JSON.stringify({event: ev}) )
        }
        // Wrapper for postMessage that queues messages while the iframe initializes
        function sendMessage(message) {
            if (unsentMessages === null)
                untrusted_frame.get(0).contentWindow.postMessage(message, untrusted_origin)
            else
                unsentMessages.push(message)
        }
        function findLine(line,w) {
            // w.indent is the indentation of javascript code by the GlowScript wrapping.
            var indent = w.indent+' ' // Error messages indent an additional space
            indent = new RegExp('^'+indent)
            line = line.replace(indent, '')
            var match = '', best = null, test
            for (var n=0; n<sourceLines.length; n++) {
                // Compiler changes "var a = 10" -> "a = 10" (with "var a" placed at top of program):
                test = sourceLines[n].replace(/^var\s*/, '') 
                for (var i=0; i<line.length; i++) {
                    if (i >= test.length) break
                    var c = line.charAt(i), t = test.charAt(i)
                    if (c != t) break
                }
                if (i > match.length) {
                    match = test.substring(0,i)
                    best = n
                }
            }
            return best+1
        }
        function insertLineNumbers(errline) { // simplifed version of the same routine in compiler.js
            var lines = sourceLines
            var comment = false
            var lineno = 0
            for (var n=2; n<lines.length-1; n++) {
                var m = lines[n].match(/^\s*(.*)/)
                var line = m[1]
                if (line.substr(0,3) == '###') {
                    comment = !comment
                    continue
                }
                if (comment) continue
                if (line.length == 0 || line.charAt(0) == '#') continue
                lineno += 3
                if (lineno >= (errline-2)) return n
            }
            return -1
        }
        function receiveMessage(event) {
            event = event.originalEvent // originalEvent is a jquery entity
            // CAREFUL: We can't trust this data - it could be malicious! Incautiously splicing it into HTML could be deadly.
            if (event.origin !== untrusted_origin) return // check the origin
            var message = JSON.parse(event.data)
                
            // Angus Croll: javascriptweblog.wordpress.com/2011/08/08/fixing-the-javascript-typeof-operator/
            // {...} "object"; [...] "array"; new Date "date"; /.../ "regexp"; Math "math"; JSON "json";
            // Number "number"; String "string"; Boolean "boolean"; new ReferenceError) "error"
            var toType = function(obj) {
                return ({}).toString.call(obj).match(/\s([a-zA-Z]+)/)[1].toLowerCase()
            }

            if (!ready) { // first-time message from run.js; check that first-time message content is {ready:true}
                if (toType(message) != 'object') return
                if (message.ready === undefined) return
                if (message.ready !== true) return
                delete message.ready
                for (var m in message) return // message should now be empty; if not, return
                ready = true
                if (unsentMessages !== null) {
                    var um = unsentMessages; unsentMessages = null
                    for (var i = 0; i < um.length; i++)
                        sendMessage(um[i])
                }
                if (isWritable) page.find(".prog-screenshot.button").removeClass("template").click( screenshot )
            }
            if (message.screenshot && isWritable && (!message.autoscreenshot || !haveScreenshot)) {
                haveScreenshot = true
                apiPut( {user:username, folder:folder, program:program}, { screenshot: message.screenshot }, function(){} )
            }
            if (message.error) {
                // Only Chrome (Aug. 2012) gives line numbers in error messages!
                var syntaxpattern = /(SyntaxError[^\d]*)([\d]*)/
                var findsyntax = message.error.match(syntaxpattern)
                if (findsyntax === null && parseVersionHeader(null).lang == 'javascript') {
                	var u = message.error.split('\n')
                	var m = u[0].match(/:(\d*):\d*:.*:(.*)/)
                	if (m !== null) {
	                	message.error = 'Error in line '+(m[1]-5)+':'+m[2]
	                	message.traceback = u[1]+'\n'+u[2]
                	}                    
                }
                if ($dialog) $dialog.dialog("close")
                $dialog = $("#program-error-dialog").clone().removeClass("template")
                $dialog.find(".error-details").text(message.error)
                $dialog.find(".error-traceback").text(message.traceback)
                $dialog.dialog({ width: "600px", autoOpen: true })
            }
        }
    }

    pages.load = async function(route) {
        try {
            var username = route.user, folder = route.folder, program = route.program
            var isWritable = route.user === loginStatus.username
            if (disable_writes) isWritable = false

            var page = $(".runPage.template").clone().removeClass("template")
            page.find("a.username").prop("href", unroute(route, {page:"user"}))
            page.find(".username").text(username)
            page.find(".foldername").text(folder)
            page.find(".programname").text(program) // + ", IDE jQuery ver. " + jQuery.fn.jquery) // To show IDE jQuery version number at top of IDE during run.
            page.find(".prog-edit.button").prop("href", unroute(route, {page:"edit"}))
            if (isWritable) page.find(".prog-edit.button").text('Edit this program')
            else page.find(".prog-edit.button").text('View this program')
            pageBody.html(page)

            // Validate that the browser supports Object.defineProperty (not ie8)
            Object.defineProperty({}, "foo", {get: function() { return "bar" }})


            var ready = false
            var untrusted_frame = page.find("iframe.untrusted-frame")
            var unsentMessages = []
            $(window).on("message", receiveMessage)
            $(document).keydown( sendEvent )
            $(document).keyup( sendEvent )

            onNavigate.on(function (cb) {
                $(document).off( "keydown", sendEvent )
                $(document).off( "keyup", sendEvent )
                $(window).off("message", receiveMessage)
                cb() 
            })

            var $dialog = null
            onNavigate.on( checkDialog )

            var haveScreenshot = true

            var response = await fetch(route.loadURL)
            var program = await response.text()
                var header = parseVersionHeader( program )
                if (header.ok) {
                    if (header.wasm && Number(header.version) < 3.2) {
                        if ($dialog) $dialog.dialog("close")
                        $dialog = $("#program-error-dialog").clone().removeClass("template")
                            .find(".error-details").text("The wasm (Pyodide) option requires Web VPython 3.2 or later. Change the program's first line to:").end()
                            .find(".error-traceback").text("Web VPython 3.2 wasm").end()
                            .dialog({ width: "600px", autoOpen: true })
                        return
                    }
                    var untrusted_src = window.public_runner_guest_url
                    var guest_url = new URL(untrusted_src)
                    untrusted_origin = guest_url.origin
                    if (header.wasm) {
                        untrusted_src = window.public_wasm_guest_url
                        guest_url = new URL(untrusted_src)
                        untrusted_origin = guest_url.origin
                    }
                    untrusted_frame.prop("src", untrusted_src)  // Start loading the run script while we wait for the program...
                    sendMessage(JSON.stringify({ program: header.source, version: header.version, lang: header.lang, wasm: header.wasm, unpackaged: header.unpackaged, autoscreenshot:isWritable && !haveScreenshot }))
                } else {
                    if ($dialog) $dialog.dialog("close")
                    $dialog = $("#version-error-dialog").clone().removeClass("template")
                        .find(".desired-version").text(parseVersionHeader.errorMessage).end()
                        .dialog({ width: "600px", autoOpen: true });
                }
            }
         
        catch (err) {
            console.log('pages.load catch', err)
            window.console && console.log("Error: ", err)
            alert("There was an error trying to run the program.")
        }

        function checkDialog(cb) {
            if ($dialog) {
                if (navigatingTo.program !== program || navigatingTo.page == "run") {
                    $dialog.dialog("close")
                } else {
                    // Keep the dialog on this page, but check again at the next transition
                    onNavigate.on( checkDialog )
                }
            }
            cb()
        }

        function screenshot(ev) {
            sendMessage(JSON.stringify({ screenshot: true }))
            ev.preventDefault()
        }

        function sendEvent(ev) {
            // Forward some key events to the iframe, since otherwise it might not get them depending on focus
            // TODO: This is far from perfect.  The iframe receives many events twice, the right context menu is not blocked
            // when a right-spin drag begins inside the iframe but ends outside, not all event data is forwarded, etc.
            if (ev.type == "keydown" || ev.type == "keyup") ev = { type:ev.type, which:ev.which }
            else return;
            if (ready)
                sendMessage( JSON.stringify({event: ev}) )
        }
        // Wrapper for postMessage that queues messages while the iframe initializes
        function sendMessage(message) {
            if (unsentMessages === null)
                untrusted_frame.get(0).contentWindow.postMessage(message, untrusted_origin)
            else
                unsentMessages.push(message)
        }
        function findLine(line,w) {
            // w.indent is the indentation of javascript code by the GlowScript wrapping.
            var indent = w.indent+' ' // Error messages indent an additional space
            indent = new RegExp('^'+indent)
            line = line.replace(indent, '')
            var match = '', best = null, test
            for (var n=0; n<sourceLines.length; n++) {
                // Compiler changes "var a = 10" -> "a = 10" (with "var a" placed at top of program):
                test = sourceLines[n].replace(/^var\s*/, '') 
                for (var i=0; i<line.length; i++) {
                    if (i >= test.length) break
                    var c = line.charAt(i), t = test.charAt(i)
                    if (c != t) break
                }
                if (i > match.length) {
                    match = test.substring(0,i)
                    best = n
                }
            }
            return best+1
        }
        function insertLineNumbers(errline) { // simplifed version of the same routine in compiler.js
            var lines = sourceLines
            var comment = false
            var lineno = 0
            for (var n=2; n<lines.length-1; n++) {
                var m = lines[n].match(/^\s*(.*)/)
                var line = m[1]
                if (line.substr(0,3) == '###') {
                    comment = !comment
                    continue
                }
                if (comment) continue
                if (line.length == 0 || line.charAt(0) == '#') continue
                lineno += 3
                if (lineno >= (errline-2)) return n
            }
            return -1
        }
        function receiveMessage(event) {
            event = event.originalEvent // originalEvent is a jquery entity
            // CAREFUL: We can't trust this data - it could be malicious! Incautiously splicing it into HTML could be deadly.
            if (event.origin !== untrusted_origin) return // check the origin
            var message = JSON.parse(event.data)
                
            // Angus Croll: javascriptweblog.wordpress.com/2011/08/08/fixing-the-javascript-typeof-operator/
            // {...} "object"; [...] "array"; new Date "date"; /.../ "regexp"; Math "math"; JSON "json";
            // Number "number"; String "string"; Boolean "boolean"; new ReferenceError) "error"
            var toType = function(obj) {
                return ({}).toString.call(obj).match(/\s([a-zA-Z]+)/)[1].toLowerCase()
            }

            if (!ready) { // first-time message from run.js; check that first-time message content is {ready:true}
                if (toType(message) != 'object') return
                if (message.ready === undefined) return
                if (message.ready !== true) return
                delete message.ready
                for (var m in message) return // message should now be empty; if not, return
                ready = true
                if (unsentMessages !== null) {
                    var um = unsentMessages; unsentMessages = null
                    for (var i = 0; i < um.length; i++)
                        sendMessage(um[i])
                }
                if (isWritable) page.find(".prog-screenshot.button").removeClass("template").click( screenshot )
            }
            if (message.screenshot && isWritable && (!message.autoscreenshot || !haveScreenshot)) {
                haveScreenshot = true
                apiPut( {user:username, folder:folder, program:program}, { screenshot: message.screenshot }, function(){} )
            }
            if (message.error) {
                // Only Chrome (Aug. 2012) gives line numbers in error messages!
                var syntaxpattern = /(SyntaxError[^\d]*)([\d]*)/
                var findsyntax = message.error.match(syntaxpattern)
                if (findsyntax === null && parseVersionHeader(null).lang == 'javascript') {
                    var u = message.error.split('\n')
                    var m = u[0].match(/:(\d*):\d*:.*:(.*)/)
                    if (m !== null) {
                        message.error = 'Error in line '+(m[1]-5)+':'+m[2]
                        message.traceback = u[1]+'\n'+u[2]
                    }                    
                }
                if ($dialog) $dialog.dialog("close")
                $dialog = $("#program-error-dialog").clone().removeClass("template")
                $dialog.find(".error-details").text(message.error)
                $dialog.find(".error-traceback").text(message.traceback)
                $dialog.dialog({ width: "600px", autoOpen: true })
            }
        }
        
        
        
        console.log("loadUrl", route.loadURL)
    }

    pages.share = function(route) {
        var username = route.user, folder = route.folder, program = route.program
        var isWritable = route.user === loginStatus.username

        var page = $(".sharePage.template").clone().removeClass("template")
        page.find("a.username").prop("href", unroute(route, {page:"user"}))
        page.find(".username").text(username)
        page.find(".foldername").text(folder)
        page.find(".programname").text(program) // + ", IDE jQuery ver. " + jQuery.fn.jquery) // To show IDE jQuery version number at top of IDE during share.
        page.find(".prog-edit.button").prop("href", unroute(route, {page:"edit"}))
        if (isWritable) page.find(".prog-edit.button").text('Edit this program')
        else page.find(".prog-edit.button").text('View this program')
        var base_link = window.location.protocol + "//" + window.location.host + window.location.pathname
        var folder_link = base_link + unroute(route, {page:"folder"})
        var run_link = base_link + unroute(route, {page:"run"})
        page.find(".run-link").prop("href", run_link).text(run_link)
        page.find(".folder-link").prop("href", folder_link).text(folder_link)
        pageBody.html(page)

        apiGet( route, function (progData) {
            var header = parseVersionHeader(progData.source)

            // TODO: Load compiler in iframe (like run page)
            if (!header.ok)
                page.find(".embedWarning").text("This program cannot be embedded because its version declaration is unknown.")
            else {
                embedHTML = '' // Will be an empty string if there is a compile error
                if (header.wasm || header.unpackaged) {
                    page.find(".embedWarning").text("HTML export is not available for programs that run via Pyodide (WASM). Use the iframe embed below to include this program in a web page.")
                    page.find(".embedSource").val('<iframe style="border-style:none; border:0; width:650px; height:500px; margin:0; padding:0;" src="' + run_link + '" allow="hid" frameborder=0></iframe>')
                    return
                }
                var pkg = window.public_package_base_url || "https://storage.googleapis.com/rswvprunner"
                var pkgv = "?v=" + (window.public_build_stamp || '')
                var compiler_url
                if (header.lang == 'vpython') {
                	compiler_url = pkg + "/package/RScompiler." + header.version + ".min.js" + pkgv
                } else compiler_url = pkg + "/package/compiler." + header.version + ".min.js" + pkgv
                window.glowscript_compile = undefined
                $.ajax({
                    url: compiler_url,
                    dataType: "script",
                    cache: true,
                    crossDomain: true  // use script tag rather than xhr
                }).fail(function (xhr, err, exc) {
                    (xhr);
                    alert(err + " getting " + xhr.url + ": " + exc)
                }).done(function () {
                    if (!window.glowscript_compile) {
                        alert("Failed to load compiler from package: " + compiler_url)
                        return
                    }
	                
                    // Look for mention of MathJax in program; don't import it if it's not used
                    var mathjax = ''
                    if (header.source.indexOf('MathJax') >= 0)
                    	mathjax = '<script type="text/javascript" src="https://cdnjs.cloudflare.com/ajax/libs/mathjax/2.7.0/MathJax.js?config=TeX-MML-AM_CHTML"></script>\n'

                    var embedScript = window.glowscript_compile(header.source,
                    		{lang: header.lang, version: header.version.substr(0,3), 
                            run: false, nodictionary: header.nodictionary})
                    console.log('ide 1343', embedScript)
					var divid = "glowscript"
                    var remove = header.version==='0.3' ? '' : '.removeAttr("id")'
                    var main
                    var v = Number(header.version.substr(0,3))
                    if (v >= 2.9) main = '__main__()' // Starting August 2019, no longer using Streamine
                    else if (v == 2.8) main = 'main(function(err) {;})' // Starting June 2019, using up-to-date Streamline file
                    else if (v >= 2.0) main = 'main(__func)' // Starting Dec. 2015, using Streamline files from Salvatore di Dio
                    else main = 'main()'
                    embedScript = ";(function() {" + embedScript + '\n;$(function(){ window.__context = { glowscript_container: $("#' + divid + '")'+remove+' }; '+main+' })})()'

                    embedScript = embedScript.replace("</", "<\\/") // escape anything that could be a close script tag... hopefully this sequence only occurs in strings!
                    var verdir = "bef1.1"
                    if (v == 1.1) verdir = "1.1"
                    else if (v >= 2.2) verdir = "2.1"
                    else verdir = header.version.substr(0,3)
                    var runner = ''
                    var exporturl = (window.public_package_base_url || "https://storage.googleapis.com/rswvprunner") + "/"
                    if (v >= 2.5 && v < 3.0) exporturl = "https://s3.amazonaws.com/glowscript/"
                    // Note: some already exported 3.0 programs contain references to s3.amazonaws.com
                    if (header.lang == 'vpython') 
                        runner = '<script type="text/javascript" src="'+exporturl+'package/RSrun.' + header.version + '.min.js"></script>\n'
                    embedHTML = ( // embedHTML is a var introduced above to make it easy for downloadHTML
                        '<div id="' + divid + '" class="glowscript">\n' + 
                        '<meta http-equiv="Content-Type" content="text/html; charset=utf-8">\n' +
                        '<link type="text/css" href="'+exporturl+'css/redmond/' + verdir + '/jquery-ui.custom.css" rel="stylesheet" />\n' +
                        '<link type="text/css" href="'+exporturl+'css/ide.css" rel="stylesheet" />\n' + 
                        mathjax +
                        '<script type="text/javascript" src="'+exporturl+'lib/jquery/' + verdir + '/jquery.min.js"></script>\n' +
                        '<script type="text/javascript" src="'+exporturl+'lib/jquery/' + verdir + '/jquery-ui.custom.min.js"></script>\n' +
                        '<script type="text/javascript" src="'+exporturl+'package/glow.' + header.version + '.min.js"></script>\n' +
                        runner +
                        '<script type="text/javascript"><!--//--><![CDATA[//><!--\n\n// START JAVASCRIPT\n' +
                        embedScript + '\n// END JAVASCRIPT\n' +
                        '\n//--><!]]></script>' +
                        '\n</div>');
                    page.find(".embedSource").text( embedHTML )
                    page.find(".prog-download-html.button").prop("href", unroute(route, {page:"downloadHTML"}))
                    page.find(".prog-download-html.button").text('Download as HTML')
                    // page.find(".prog-edit.button").prop("href", unroute(route, {page:"edit"}))
                    // if (isWritable) page.find(".prog-edit.button").text('Edit this program')
                    // else page.find(".prog-edit.button").text('View this program')
                })
            }
        })
        var frameSrc = run_link
        var frameHTML = '<iframe style="border-style:none; border:0; width:650px; height:500px; margin:0; padding:0;" src="' + frameSrc + '" allow="hid" frameborder=0></iframe>'
        page.find(".frameSource").html( frameHTML );
    }
    pages.downloadHTML = function(route) { // Download an .html file suitable for running just by clicking it
        if (embedHTML.length > 0) {
            let a = document.createElement("a")
            a.setAttribute('href', 'data:text/text;charset=utf-8,' + encodeURIComponent(embedHTML));
            a.setAttribute('download', route.program+'.html');
            a.click()
            a.remove()
        }
        
        navigate(unroute(route, {page:"edit"})) // return to (stay on) edit page
    }
    pages.downloadProgram = function(route) { // Currently the only program option is download (download a program to user computer)
        apiDownload( {user:route.user, folder:route.folder, program: route.program, option:'downloadProgram'}, function(ret) {
    		window.location = apiURL(route) // this sends the file to the user's download folder
        	navigate(unroute(route, {page:"edit"})) // return to (stay on) edit page
    	})
    }
    pages.edit = function(route) {
        var username = route.user, folder = route.folder, program = route.program // string variables
        
        var isWritable = route.user === loginStatus.username
        if (disable_writes) isWritable = false

        var page = $(".editPage.template").clone().removeClass("template")
        page.find("a.username").prop("href", unroute({page:"user", user:username}))
        page.find(".username").text(username)
        //page.find(".foldername").text(folder) // not displayed; not referenced in index.html
        page.find(".programname").text(program) // + ", IDE jQuery ver. " + jQuery.fn.jquery) // To show IDE jQuery version number at top of IDE during edit.
        var run_link = unroute({page:"run", user:username, folder:folder, program:program})
        page.find(".prog-run.button").prop("href", run_link).prop("title", "Press Ctrl-1 to run\nPress Ctrl-2 to run in another window")
        page.find(".prog-share.button").prop("href", unroute({page:"share", user:username, folder:folder, program:program}))
        page.find(".prog-download.button").prop("href", unroute({page:"downloadProgram", user:username, folder:folder, program:program}))
        if (!isWritable) page.find(".readonly").removeClass("template")

        pageBody.html(page)
        var thisPage = pageNumber

        // I (David Scherer) decided to process shortcuts myself instead of relying on ACE, because 
        // ACE might not always have focus
        $(document).keydown( shortcutKey )
        if (!isWritable) onNavigate.on( function(cb) { closeEditor(); cb() } )
        function closeEditor() { $(document).off("keydown", shortcutKey) }
        function shortcutKey(ev) {
            // Ctrl-1: Run
            // I (David Scherer) haven't figured out how to change or disable keyboard shortcuts in ACE, 
            // so Ctrl-R is not available - I used Ctrl-1 (like Ctrl-!)
            if (ev.ctrlKey && ev.keyCode == "1".charCodeAt(0)) {
                ev.preventDefault()
                navigate(run_link)
            }
            if (ev.ctrlKey && ev.keyCode == "2".charCodeAt(0)) {
                ev.preventDefault()
                // If I don't pass anything for features, I get a new tab instead of a separate window
                var features = "titlebar=yes,location=yes,resizable=yes,scrollbars=yes,status=yes,toolbar=yes"
                window.open("/#/", "GlowScriptRun", features)
                window.open(run_link, "GlowScriptRun", features)
            }
        }

        // If the user leaves before the program arrives, there is nothing to save.
        var loaded = false
        if (isWritable) onNavigate.on( function(cb) { if (!loaded) closeEditor(); cb() } )

        apiGet( {user:username, folder:folder, program:program}, function (progData) {
            if (thisPage !== pageNumber) return // the user has moved on
        	page.find(".prog-datetime").text(date_to_string(progData.datetime))
        	// program is the name of the file; progData.source is the program source in that file
        	var lang = parseVersionHeader(progData.source).lang
            if (!(lang == 'javascript' || lang == 'vpython')) lang = 'javascript'
            
            var isMobileDevice = navigator.userAgent.match(/Android|BlackBerry|iPhone|iPad|iPod|Opera Mini|IEMobile/i)
                || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))
            if (isMobileDevice) {
                var editor = GSedit
                window.editor = editor
                editor.init(page.find(".program-editor"), progData.source, !isWritable)
                if (isWritable) {
                    var save = saver( {user:username, folder:folder, program:program},
                        function () { return editor.getValue() },
                        function (status) { page.find(".program-status").text(" ("+status+")") }
                    )
                    loaded = true
                    leaveEditor(save, route, closeEditor)
                    editor.change = function () { save(1000) }
                }
            } else whenMonacoReady(function () {
                if (thisPage !== pageNumber) return
                let wmargin = 40 // from right edge of text to right edge of window
                let hmargin = 60 // from bottom of text to bottom of window

                if (!window._vpythonCompletionsRegistered) {
                    window._vpythonCompletionsRegistered = true

                    var vpythonSignatures = {
                        sphere:    ['pos','radius','color','opacity','axis','visible','texture','make_trail','shininess','emissive','canvas','up','group'],
                        box:       ['pos','length','height','width','color','opacity','axis','visible','texture','make_trail','shininess','emissive','canvas','up','group'],
                        cylinder:  ['pos','axis','radius','color','opacity','visible','texture','make_trail','shininess','emissive','canvas','up','group'],
                        cone:      ['pos','axis','radius','color','opacity','visible','texture','make_trail','shininess','emissive','canvas','up','group'],
                        arrow:     ['pos','axis','color','opacity','shaftwidth','headwidth','headlength','visible','texture','make_trail','shininess','emissive','canvas','up','group'],
                        helix:     ['pos','axis','radius','coils','thickness','color','opacity','visible','shininess','emissive','canvas','make_trail','up'],
                        ring:      ['pos','axis','radius','thickness','color','opacity','visible','texture','make_trail','shininess','emissive','canvas','up','group'],
                        ellipsoid: ['pos','length','height','width','color','opacity','axis','visible','texture','make_trail','shininess','emissive','canvas','up','group'],
                        pyramid:   ['pos','axis','length','height','width','color','opacity','visible','texture','make_trail','shininess','emissive','canvas','up','group'],
                        curve:     ['pos','color','radius','retain','visible','origin','shininess','emissive','canvas','up'],
                        points:    ['pos','color','radius','opacity','size_units','visible','shininess','emissive','canvas'],
                        label:     ['pos','text','color','height','opacity','align','xoffset','yoffset','background','border','font','box','line','linecolor','linewidth','visible','canvas'],
                        text:      ['text','pos','height','color','align','opacity','font','billboard','axis','depth','visible','shininess','emissive','canvas','up','group'],
                        canvas:    ['width','height','background','title','caption','aria_label','caption_aria_live','visible','resizable','align','pixel_to_world'],
                        vector:    ['x','y','z'],
                        vec:       ['x','y','z'],
                        graph:     ['title','xtitle','ytitle','xmin','xmax','ymin','ymax','width','height','aria_label','background','foreground','align','scroll','fast','logx','logy'],
                        gcurve:    ['color','label','legend','width','data','graph'],
                        gdots:     ['color','label','legend','size','data','graph'],
                        gvbars:    ['color','delta','label','legend','data','graph'],
                        ghbars:    ['color','delta','label','legend','data','graph'],
                        button:    ['bind','text','color','background','disabled','aria_label','pos'],
                        checkbox:  ['bind','text','checked','disabled','aria_label','msg','id','pos'],
                        radio:     ['bind','text','name','checked','aria_label','disabled','id','pos'],
                        slider:    ['bind','min','max','value','step','length','aria_label','aria_labelledby','aria_describedby','disabled','on_focus','width','vertical','align','pos'],
                        wtext:     ['text','aria_hidden'],
                        menu:      ['bind','choices','index','selected','pos','disabled'],
                        // Python built-in functions
                        range:     ['start', 'stop', 'step'],
                        print:     ['*values'],
                        len:       ['object'],
                        abs:       ['x'],
                        round:     ['number', 'ndigits'],
                        int:       ['x'],
                        float:     ['x'],
                        str:       ['object'],
                        bool:      ['x'],
                        list:      ['iterable'],
                        tuple:     ['iterable'],
                        set:       ['iterable'],
                        dict:      [],
                        type:      ['object'],
                        isinstance:['object', 'classinfo'],
                        input:     ['prompt'],
                        sum:       ['iterable', 'start'],
                        max:       ['iterable'],
                        min:       ['iterable'],
                        sorted:    ['iterable', 'key', 'reverse'],
                        reversed:  ['sequence'],
                        enumerate: ['iterable', 'start'],
                        zip:       ['*iterables'],
                        map:       ['function', 'iterable'],
                        filter:    ['function', 'iterable'],
                        // Math functions available in VPython
                        sqrt:      ['x'],
                        sin:       ['x'],
                        cos:       ['x'],
                        tan:       ['x'],
                        asin:      ['x'],
                        acos:      ['x'],
                        atan:      ['x'],
                        atan2:     ['y', 'x'],
                        degrees:   ['x'],
                        radians:   ['x'],
                        floor:     ['x'],
                        ceil:      ['x'],
                        log:       ['x', 'base'],
                        exp:       ['x'],
                        pow:       ['x', 'y'],
                    }

                    // color.X constants and color.gray() function
                    var colorConstants = ['red','green','blue','cyan','magenta','yellow','orange','purple','white','black']
                    var colorConstantDocs = {
                        red:'vec(1,0,0)', green:'vec(0,1,0)', blue:'vec(0,0,1)',
                        cyan:'vec(0,1,1)', magenta:'vec(1,0,1)', yellow:'vec(1,1,0)',
                        orange:'vec(1,0.6,0)', purple:'vec(0.4,0,1)', white:'vec(1,1,1)', black:'vec(0,0,0)'
                    }

                    var memberMap = {
                        textures: ['rock','rough','wood','gravel','metal','granite','stucco','stones','checker','checks','marble','earth','cloud','flower','water','ice'],
                        shapes:   ['rectangle','circle','triangle','pentagon','hexagon','cross','L_shape','T_shape','arc','ring','line','points'],
                        paths:    ['circle','rectangle','line','arc']
                    }

                    // Type and description for each parameter name
                    var paramInfo = {
                        pos:         { type:'vector',   doc:'Position. Default: `vec(0,0,0)`' },
                        color:       { type:'vector',   doc:'Color. Use `color.red`, `vec(r,g,b)`, etc. Default: `color.white`' },
                        opacity:     { type:'scalar',   doc:'Transparency: 0=invisible, 1=opaque. Default: 1' },
                        axis:        { type:'vector',   doc:'Orientation and length. Default: `vec(1,0,0)`' },
                        visible:     { type:'boolean',  doc:'Whether the object is displayed. Default: `True`' },
                        texture:     { type:'string',   doc:'Surface texture. Use `textures.wood`, a file path, or URL' },
                        make_trail:  { type:'boolean',  doc:'Leave a trail as the object moves. Default: `False`' },
                        shininess:   { type:'scalar',   doc:'0 = matte, 1 = highly shiny. Default: 0.6' },
                        emissive:    { type:'boolean',  doc:'If `True`, object glows (unaffected by scene lighting). Default: `False`' },
                        canvas:      { type:'canvas',   doc:'Canvas to place the object in. Default: most recently created canvas' },
                        up:          { type:'vector',   doc:'Which direction is "up" for the object. Default: `vec(0,1,0)`' },
                        group:       { type:'group',    doc:'Group this object belongs to' },
                        radius:      { type:'scalar',   doc:'Radius. Default: 1' },
                        length:      { type:'scalar',   doc:'Length along axis. Default: 1' },
                        height:      { type:'scalar',   doc:'Height. Default: 1' },
                        width:       { type:'scalar',   doc:'Width. Default: 1' },
                        size:        { type:'vector',   doc:'Size as `vec(length, height, width)`' },
                        thickness:   { type:'scalar',   doc:'Thickness of the ring or helix strand. Default: 0.1*radius' },
                        coils:       { type:'scalar',   doc:'Number of coils. Default: 5' },
                        shaftwidth:  { type:'scalar',   doc:'Width of arrow shaft. Default: 0.1*length' },
                        headwidth:   { type:'scalar',   doc:'Width of arrowhead. Default: 2*shaftwidth' },
                        headlength:  { type:'scalar',   doc:'Length of arrowhead. Default: 3*shaftwidth' },
                        retain:      { type:'integer',  doc:'Max points to keep in curve. Default: -1 (unlimited)' },
                        origin:      { type:'vector',   doc:'Offset applied to all curve points' },
                        size_units:  { type:'string',   doc:'`"world"` (default) or `"pixels"`' },
                        text:        { type:'string',   doc:'Text to display' },
                        xoffset:     { type:'scalar',   doc:'Horizontal pixel offset from `pos`. Default: 0' },
                        yoffset:     { type:'scalar',   doc:'Vertical pixel offset from `pos`. Default: 0' },
                        space:       { type:'scalar',   doc:'Radius of blank sphere around `pos`. Default: 0' },
                        border:      { type:'scalar',   doc:'Padding inside label box in pixels. Default: 5' },
                        font:        { type:'string',   doc:'Font name. Default: `"sans"`' },
                        align:       { type:'string',   doc:'`"left"`, `"right"`, or `"center"`. Default: `"center"`' },
                        background:  { type:'vector',   doc:'Background color. Default: `color.black`' },
                        box:         { type:'boolean',  doc:'Draw a box around the label. Default: `True`' },
                        line:        { type:'boolean',  doc:'Draw a line to `pos`. Default: `True`' },
                        linecolor:   { type:'vector',   doc:'Color of the line. Default: same as `color`' },
                        linewidth:   { type:'scalar',   doc:'Line width in pixels. Default: 1' },
                        billboard:   { type:'boolean',  doc:'If `True`, text always faces the camera. Default: `False`' },
                        depth:       { type:'scalar',   doc:'Depth of extruded text. Default: 0.2*height' },
                        title:       { type:'string',   doc:'Text displayed above the canvas' },
                        caption:     { type:'string',   doc:'Text displayed below the canvas' },
                        resizable:   { type:'boolean',  doc:'User can resize the canvas. Default: `True`' },
                        pixel_to_world: { type:'scalar',doc:'Width of one pixel in world units (read-only)' },
                        aria_label:  { type:'string',   doc:'Accessible label for screen readers' },
                        caption_aria_live: { type:'string', doc:'`"polite"`, `"assertive"`, or `"off"` — announces caption changes to screen readers' },
                        xtitle:      { type:'string',   doc:'Label for the x-axis' },
                        ytitle:      { type:'string',   doc:'Label for the y-axis' },
                        xmin:        { type:'scalar',   doc:'Minimum x value (auto-scaled if omitted)' },
                        xmax:        { type:'scalar',   doc:'Maximum x value (auto-scaled if omitted)' },
                        ymin:        { type:'scalar',   doc:'Minimum y value (auto-scaled if omitted)' },
                        ymax:        { type:'scalar',   doc:'Maximum y value (auto-scaled if omitted)' },
                        foreground:  { type:'vector',   doc:'Color of axes and labels. Default: `color.black`' },
                        scroll:      { type:'boolean',  doc:'Scroll graph horizontally. Default: `False`' },
                        fast:        { type:'boolean',  doc:'Faster but less precise rendering. Default: `True`' },
                        logx:        { type:'boolean',  doc:'Logarithmic x-axis. Default: `False`' },
                        logy:        { type:'boolean',  doc:'Logarithmic y-axis. Default: `False`' },
                        label:       { type:'string',   doc:'Legend label for this plot' },
                        legend:      { type:'boolean',  doc:'Show a legend entry. Default: `True`' },
                        data:        { type:'list',     doc:'Initial data as `[[x,y], ...]`' },
                        graph:       { type:'graph',    doc:'Graph to plot on. Default: most recently created graph' },
                        delta:       { type:'scalar',   doc:'Bar width. Default: 1' },
                        bind:        { type:'function', doc:'Function called when the widget is activated' },
                        disabled:    { type:'boolean',  doc:'If `True`, widget is grayed out and inactive. Default: `False`' },
                        checked:     { type:'boolean',  doc:'Initial checked state. Default: `False`' },
                        name:        { type:'string',   doc:'Name shared by radio buttons in a group' },
                        id:          { type:'any',      doc:'Custom identifier, available as `evt.id` in the handler' },
                        msg:         { type:'string',   doc:'Tooltip message shown on hover' },
                        min:         { type:'scalar',   doc:'Minimum slider value. Default: 0' },
                        max:         { type:'scalar',   doc:'Maximum slider value. Default: 1' },
                        value:       { type:'scalar',   doc:'Current value' },
                        step:        { type:'scalar',   doc:'Step size. Default: 0.001*(max-min)' },
                        vertical:    { type:'boolean',  doc:'Vertical slider. Default: `False`' },
                        left:        { type:'scalar',   doc:'Left margin in pixels. Default: 12' },
                        right:       { type:'scalar',   doc:'Right margin in pixels. Default: 12' },
                        top:         { type:'scalar',   doc:'Top margin in pixels. Default: 0' },
                        bottom:      { type:'scalar',   doc:'Bottom margin in pixels. Default: 0' },
                        choices:     { type:'list',     doc:'List of option strings' },
                        index:       { type:'integer',  doc:'Initially selected index. Default: 0' },
                        selected:    { type:'string',   doc:'Currently selected text (readable/settable)' },
                        aria_hidden: { type:'boolean',  doc:'If `True`, hidden from screen readers' },
                        aria_labelledby:  { type:'widget', doc:'Widget whose text provides the accessible label' },
                        aria_describedby: { type:'widget', doc:'Widget whose text provides the accessible description' },
                        on_focus:    { type:'function', doc:'Called when the slider receives focus' },
                        x:           { type:'scalar',   doc:'x component' },
                        y:           { type:'scalar',   doc:'y component' },
                        z:           { type:'scalar',   doc:'z component' },
                    }

                    // Returns the name of the innermost VPython function call the cursor is inside, or null
                    function getEnclosingCall(text) {
                        var depth = 0
                        for (var i = text.length - 1; i >= 0; i--) {
                            var ch = text[i]
                            if (ch === ')') { depth++ }
                            else if (ch === '(') {
                                if (depth === 0) {
                                    var m = text.substring(0, i).match(/(\w+)\s*$/)
                                    if (!m) return null
                                    if (vpythonSignatures[m[1]]) return m[1]
                                    var uf = window._vpythonUserFuncs
                                    return (uf && uf[m[1]]) ? m[1] : null
                                }
                                depth--
                            }
                        }
                        return null
                    }

                    // Returns true when the cursor is after '=' in a keyword argument value position,
                    // e.g. sphere(pos=<cursor>) — should suggest values, not more parameter names
                    function isInValuePosition(text) {
                        var depth = 0
                        for (var i = text.length - 1; i >= 0; i--) {
                            var ch = text[i]
                            if (ch === ')') { depth++ }
                            else if (ch === '(') {
                                if (depth === 0) return text.substring(i + 1).indexOf('=') >= 0
                                depth--
                            } else if (ch === ',' && depth === 0) {
                                return text.substring(i + 1).indexOf('=') >= 0
                            }
                        }
                        return false
                    }

                    monaco.languages.registerCompletionItemProvider('python', {
                        triggerCharacters: ['.', '(', ','],
                        provideCompletionItems: function(model, position) {
                            var textUntilPosition = model.getValueInRange({
                                startLineNumber: position.lineNumber,
                                startColumn: 1,
                                endLineNumber: position.lineNumber,
                                endColumn: position.column
                            })
                            var word = model.getWordUntilPosition(position)
                            var range = {
                                startLineNumber: position.lineNumber,
                                endLineNumber: position.lineNumber,
                                startColumn: word.startColumn,
                                endColumn: word.endColumn
                            }

                            var dotMatch = textUntilPosition.match(/(\w+)\.$/)
                            if (dotMatch) {
                                var obj = dotMatch[1]
                                if (obj === 'color') {
                                    var suggestions = colorConstants.map(function(c) {
                                        return { label: c, kind: monaco.languages.CompletionItemKind.EnumMember,
                                            detail: 'vector', documentation: { value: colorConstantDocs[c] },
                                            insertText: c, range: range }
                                    })
                                    suggestions.push({ label: 'gray(...)', kind: monaco.languages.CompletionItemKind.Function,
                                        detail: '(luminance) → vector',
                                        documentation: { value: '`luminance`: 0.0 (black) to 1.0 (white)\n\nExample: `color.gray(0.5)`' },
                                        insertText: 'gray(${1:0.5})',
                                        insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                                        range: range })
                                    return { suggestions: suggestions }
                                }
                                var members = memberMap[obj]
                                if (!members) return { suggestions: [] }
                                return {
                                    suggestions: members.map(function(m) {
                                        return { label: m, kind: monaco.languages.CompletionItemKind.EnumMember, insertText: m, range: range }
                                    })
                                }
                            }

                            var enclosingCall = getEnclosingCall(textUntilPosition)
                            // vec/vector take positional args only — don't suggest x=, y=, z= kwargs
                            if (enclosingCall && enclosingCall !== 'vec' && enclosingCall !== 'vector' && !isInValuePosition(textUntilPosition)) {
                                var callParams = vpythonSignatures[enclosingCall] ||
                                    (window._vpythonUserFuncs && window._vpythonUserFuncs[enclosingCall]) || []
                                return {
                                    suggestions: callParams.map(function(p) {
                                        var info = paramInfo[p] || {}
                                        return { label: p + '=', kind: monaco.languages.CompletionItemKind.Field,
                                            detail: info.type || '',
                                            documentation: info.doc ? { value: info.doc } : undefined,
                                            insertText: p + '=', range: range }
                                    })
                                }
                            }

                            var topLevel = [
                                'sphere','box','cylinder','cone','arrow','curve','helix','ring',
                                'ellipsoid','pyramid','text','label','points','compound','extrusion',
                                'canvas','vector','vec','rate','sleep','color','textures','shapes','paths',
                                'graph','gcurve','gdots','gvbars','ghbars',
                                'mag','norm','hat','cross','dot','diff_angle','rotate',
                                'pi','scene',
                                'button','checkbox','radio','slider','wtext','menu',
                                'range','len','print','abs','round','int','float','str','bool',
                                'list','tuple','set','dict','type','isinstance','input',
                                'sum','max','min','sorted','reversed','enumerate','zip','map','filter',
                                'sqrt','sin','cos','tan','asin','acos','atan','atan2',
                                'degrees','radians','floor','ceil','log','exp','pow',
                                'True','False','None'
                            ]
                            var suggestions = topLevel.map(function(sym) {
                                return { label: sym, kind: monaco.languages.CompletionItemKind.Function, insertText: sym, range: range }
                            })
                            var uf = window._vpythonUserFuncs || {}
                            Object.keys(uf).forEach(function(fn) {
                                suggestions.push({ label: fn, kind: monaco.languages.CompletionItemKind.Function, insertText: fn, range: range })
                            })
                            var uv = window._vpythonUserVars || []
                            uv.forEach(function(vn) {
                                suggestions.push({ label: vn, kind: monaco.languages.CompletionItemKind.Variable, insertText: vn, range: range })
                            })
                            return { suggestions: suggestions }
                        }
                    })

                    monaco.languages.registerSignatureHelpProvider('python', {
                        signatureHelpTriggerCharacters: ['(', ','],
                        provideSignatureHelp: function(model, position) {
                            var fullText = model.getValueInRange({
                                startLineNumber: 1, startColumn: 1,
                                endLineNumber: position.lineNumber, endColumn: position.column
                            })
                            var depth = 0, commas = 0, funcName = null
                            for (var i = fullText.length - 1; i >= 0; i--) {
                                var ch = fullText[i]
                                if (ch === ')') { depth++ }
                                else if (ch === '(') {
                                    if (depth === 0) {
                                        var m = fullText.substring(0, i).match(/(\w+)\s*$/)
                                        if (m && (vpythonSignatures[m[1]] || (window._vpythonUserFuncs && window._vpythonUserFuncs[m[1]]))) { funcName = m[1]; break }
                                        return null
                                    }
                                    depth--
                                } else if (ch === ',' && depth === 0) { commas++ }
                            }
                            if (!funcName) return null
                            var params = vpythonSignatures[funcName] || (window._vpythonUserFuncs && window._vpythonUserFuncs[funcName]) || []
                            var label = funcName + '(' + params.join(', ') + ')'
                            return {
                                value: {
                                    signatures: [{
                                        label: label,
                                        parameters: params.map(function(p) {
                                            var idx = label.indexOf(p)
                                            return { label: [idx, idx + p.length] }
                                        })
                                    }],
                                    activeSignature: 0,
                                    activeParameter: Math.min(commas, params.length - 1)
                                },
                                dispose: function() {}
                            }
                        }
                    })
                }

                var hintsOn = getEditorSettings().hints === true // default off: hints can surprise novices
                function hintOptions(on) {
                    return {
                        quickSuggestions: on,
                        suggestOnTriggerCharacters: on,
                        parameterHints: { enabled: on },
                    }
                }

                var editor = monaco.editor.create(page.find('.program-editor')[0], Object.assign({
                    language: 'python',
                    value: progData.source,
                    readOnly: !isWritable,
                    theme: getEditorSettings().darkMode ? 'vs-dark' : 'vs',
                }, hintOptions(hintsOn)))

                // An editor left behind keeps its text, and in Firefox can keep receiving keystrokes.
                function disposeEditor() {
                    window.onresize = null
                    var model = editor.getModel()
                    editor.dispose()
                    if (model) model.dispose()
                }
                if (!isWritable) onNavigate.on(function (cb) { disposeEditor(); cb() })

                page.find(".editor-dark-checkbox")
                    .prop("checked", !!getEditorSettings().darkMode)
                    .on("change", function() {
                        monaco.editor.setTheme(this.checked ? 'vs-dark' : 'vs')
                        saveEditorSetting('darkMode', this.checked)
                    })

                page.find(".editor-hints-checkbox")
                    .prop("checked", hintsOn)
                    .on("change", function() {
                        editor.updateOptions(hintOptions(this.checked))
                        saveEditorSetting('hints', this.checked)
                    })

                editor.layout({width: window.innerWidth-wmargin, height: window.innerHeight-hmargin})

                window.onresize = () => {
                    var w = window.innerWidth - wmargin;
                    var h = window.innerHeight- hmargin;
                    editor.layout({width: w, height: h});
                };

                // Document scanner: extract user-defined functions and variables for completions
                window._vpythonUserFuncs = {}
                window._vpythonUserVars = []
                function _scanUserSymbols(model) {
                    var text = model.getValue()
                    var funcs = {}, vars = [], seen = {}
                    var defRe = /^[ \t]*def\s+(\w+)\s*\(([^)]*)\)/gm
                    var m
                    while ((m = defRe.exec(text)) !== null) {
                        var params = m[2].trim() ? m[2].trim().split(/\s*,\s*/).map(function(p) {
                            return p.replace(/\s*=.*$/, '').replace(/^\*+/, '').trim()
                        }).filter(Boolean) : []
                        funcs[m[1]] = params
                    }
                    var assignRe = /^(\w+)\s*=/gm
                    while ((m = assignRe.exec(text)) !== null) {
                        if (!seen[m[1]] && m[1] !== 'True' && m[1] !== 'False' && m[1] !== 'None') {
                            seen[m[1]] = true
                            vars.push(m[1])
                        }
                    }
                    window._vpythonUserFuncs = funcs
                    window._vpythonUserVars = vars
                }
                _scanUserSymbols(editor.getModel())
                editor.getModel().onDidChangeContent(function() { _scanUserSymbols(editor.getModel()) })

                if (isWritable) {
                    var save = saver( {user:username, folder:folder, program:program},
                        function () { 
                            return editor.getValue() 
                        },
                        function (status) { 
                            page.find(".program-status").text(" ("+status+")") 
                        }
                    )
                    // Save immediately when navigating away from this page
                    loaded = true
                    leaveEditor(save, route, function () { closeEditor(); disposeEditor() })
                    editor.onDidChangeModelContent(()=> {
                        save(1000)  // Save after 1 second of not typing
                    })
                    editor.focus() // Focus the editor when the page loads
                }
            })
        }
    )}
    
    
    function iframefix() {
        // When a mouse operation is started outside an iframe, cover all iframes on the page so
        // that mousemove events don't get eaten by them.  Supposedly jquery UI 1.9 will have this
        // feature, so maybe this can be removed in the future.
    
        $(document).mousedown(function(ev) {
                    $("iframe").not(".iframefix").not(".template iframe").each( function() {
                ("iframefix", this, this.offsetWidth, this.offsetHeight, this.width)
                $('<div class="iframefix" style="background: #fff;"></div>')
                    .css({
                        width: this.offsetWidth+"px", 
                        height: this.offsetHeight+"px",
                        position: "absolute",
                        opacity: "0.001",
                        zIndex: 1000 })
                    .css($(this).offset())
                    .appendTo("body")
            })
        })
        $(document).mouseup(function(ev) {
            $(".iframefix").remove()
        })
    }
    iframefix()
    window.onhashchange()
})
