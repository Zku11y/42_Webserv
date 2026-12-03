*This project has been created as part of the 42 curriculum by \_\_\_\_\_\_\_\_, \_\_\_\_\_\_\_\_, \_\_\_\_\_\_\_\_.*

# Webserv

## Description

Webserv is a custom HTTP server written in C++98 as part of the 42 curriculum. The goal is to understand how a web server communicates with clients, manages concurrent connections, interprets HTTP requests and delivers static or dynamically generated resources, without relying on an existing web server or external libraries.

Our implementation uses a single `poll()` event loop to manage listening sockets, client connections and CGI pipes. It supports HTTP/1.1, configurable websites, file uploads and deletion, directory listings, redirects, custom error pages and CGI execution. Cookies and session management extend the server with a simple demonstration of state across HTTP requests.

### Features

| Area | Implementation |
| --- | --- |
| Networking | TCP sockets, non-blocking socket and CGI pipe I/O, a single `poll()` loop, multiple listening ports, partial reads and writes |
| HTTP | Request-line and header parsing, GET, POST, DELETE, Content-Length and chunked request bodies, HTTP response serialization |
| Configuration | NGINX-inspired server and location blocks, body-size limits, allowed methods, roots, indexes, redirects, custom error pages |
| Resources | Static files, binary uploads, separate upload storage, file deletion, automatic directory listings |
| CGI | Extension-based interpreter selection, environment variables, request body through stdin, output through stdout, execution timeout and output limit |
| Sessions (bonus) | Session cookies, in-memory session storage, visit counter, reset and automatic expiration |
| Multiple CGI types (bonus) | Python and Bash, with a configurable interpreter for other extensions |

## Instructions

### Requirements

- Linux (the development and testing environment used for this implementation).
- A C++ compiler supporting C++98, and GNU Make.
- Python 3 and Bash for the corresponding CGI configurations.
- A browser or `curl` for HTTP testing.
- Optional testing tools: Siege, Valgrind and the supplied 42 tester binaries.

The server does not require external C++ libraries. CGI interpreters and testing tools are separate programs.

### Compilation

From the root of the repository:

```bash
make
```

The Makefile builds the `webserv` executable using `c++` and the flags `-Wall -Wextra -Werror -std=c++98`.

```bash
make clean     # Remove object files
make fclean    # Remove object files and the executable
make re        # Rebuild the project
```

### Execution

```bash
./webserv default.conf
```

Run from the repository root so that the relative filesystem paths in the configuration resolve correctly. Stop the server with `Ctrl+C`.

The configuration used for development defines two websites:

| Address | Purpose | Root directory |
| --- | --- | --- |
| `http://127.0.0.1:8080/` | Main demonstration website | `www/Our_Site/` |
| `http://127.0.0.1:8090/` | 42 tester website | `www/YoupiBanane/` |

If using the tester configuration on another machine, update the absolute `cgi_tester` interpreter path to match the local repository. Verify that the configured CGI interpreters exist and are executable.

### Configuration

A minimal example for the demonstration website:

```nginx
server {
    listen 8080;
    host 127.0.0.1;
    client_max_body_size 128000000;

    error_page 404 www/Our_Site/errors/404.html;
    error_page 500 www/Our_Site/errors/500.html;

    location / {
        methods GET;
        root www/Our_Site/;
        index index.html;
        autoindex on;
    }

    location /up {
        methods GET POST DELETE;
        root www/Our_Site/uploads;
        upload_enable on;
        upload_store www/Our_Site/uploads/test;
        autoindex on;
    }

    location /old {
        methods GET;
        return 301 /;
    }

    location /cgi {
        methods GET POST;
        root www/Our_Site/cgi-bin;
        cgi_ext .py /usr/bin/python3;
        cgi_ext .sh /bin/bash;
    }
}
```

The most specific matching location is selected. Resource paths are resolved relative to that location's configured root, after removing the matched URL prefix. When uploads are enabled, POST uses `upload_store` instead of `root`. Body-size limits can also be configured per location.

Use trusted CGI directories that are separate from writable upload directories. Ensure CGI scripts cannot also be served as static files through another route. For example, the CGI location can be named `/cgi-bin` to match the directory beneath the website root; adjust CGI URLs accordingly.

### Usage examples

The examples below use the main server and the `/up`, `/old` and `/cgi` locations shown above.

```bash
BASE=http://127.0.0.1:8080

# Static files and the default index
curl -i "$BASE/"
curl -i "$BASE/style.css"

# Directory listing and redirect
curl -i "$BASE/up/test/"
curl -i -L "$BASE/old"

# Custom error page and a disallowed method
curl -i "$BASE/nonexistent.txt"
curl -i -X POST --data 'Hello' "$BASE/"
```

#### Upload, retrieve and delete a file

```bash
NAME="webserv_demo_$(date +%s)_$$.txt"
printf 'Hello from Webserv\n' > /tmp/webserv_demo.txt

# POST: 201 Created
curl -i --data-binary @/tmp/webserv_demo.txt "$BASE/up/$NAME"

# GET: 200 OK
curl -fsS "$BASE/up/test/$NAME" -o /tmp/webserv_download.txt
cmp /tmp/webserv_demo.txt /tmp/webserv_download.txt

# DELETE: 204 No Content
curl -i -X DELETE "$BASE/up/test/$NAME"
```

Because the configured upload store is a subdirectory of the GET/DELETE root, uploaded files are retrieved and deleted through `/up/test/` rather than `/up/`. This is an intentional configuration choice.

#### CGI

The supplied Bash script can be invoked using:

```bash
curl -i "$BASE/cgi/list.sh"
```

Python scripts placed in the configured CGI directory can be invoked with GET or POST. For example, if a script named `example.py` is present:

```bash
curl -i "$BASE/cgi/example.py?name=webserv"
curl -i --data-binary 'Hello CGI' "$BASE/cgi/example.py"
```

The server decodes chunked request bodies before passing them to CGI stdin, provides request information in environment variables, executes the interpreter in the script's directory and collects stdout until EOF. It then parses the CGI headers and constructs an HTTP response. CGI failures and timeouts are handled with error responses.

#### Cookies and sessions (bonus)

```bash
JAR=$(mktemp)

curl -i -c "$JAR" "$BASE/session"
curl -i -b "$JAR" -c "$JAR" "$BASE/session"
curl -i -b "$JAR" -c "$JAR" "$BASE/session?reset=1"

rm -f "$JAR"
```

The first request creates a session and returns a `Set-Cookie` header and JSON containing a session ID and visit count. Subsequent requests with the cookie reuse the session. The reset endpoint creates a new session. Sessions expire after 30 minutes of inactivity, and the server checks for expired entries every 60 seconds. This is a demonstration of session management, not a production authentication system.

## Architecture

```text
Configuration parser
        |
        v
Listening sockets --> Single poll() event loop
                        |             |
                  Client sockets   CGI pipes
                        |             |
                   HTTP parser        |
                        |             |
                   HttpRequest        |
                        |             |
                Resource handling     |
             (GET / POST / DELETE)    |
                        |             |
                 Static files / CGI --+
                        |
                   HttpResponse
                        |
                Response builder
                        |
                 Client socket
```

The implementation separates networking, protocol parsing and resource handling. Socket and CGI pipe I/O is driven by readiness events. Regular disk files are accessed directly, as permitted by the Webserv subject (version 24.0, section IV.1).

| Component | Responsibilities |
| --- | --- |
| `src/core/server.cpp` | Listening sockets, client lifecycle, event loop, timeouts, CGI pipe monitoring and child cleanup |
| `src/http/config.cpp`, `configParser.cpp` | Configuration parsing and validation |
| `src/http/http.cpp`, `http_helper.cpp` | Incremental HTTP request parsing, headers, body framing and chunk decoding |
| `src/http/response.cpp` | HTTP status lines, response headers, cookies and response serialization |
| `src/Execution/Exec_Rsp.cpp` | Location selection, path resolution, static files, uploads, deletion, redirects, autoindex and resource error responses |
| `src/Execution/Exec_Cgi.cpp` | CGI environment, interpreter execution, pipes and output parsing |
| `src/http/session.cpp` | Session creation, lookup, expiration and cleanup |

### Scope and technical choices

- Multiple websites are selected by their listening interface and port. Name-based virtual hosting is outside our implementation scope and is optional in the subject.
- CGI is selected by file extension. Additional path segments after the script filename and CGI internal redirects are not implemented as general features; the current `PATH_INFO` behavior is retained for tester compatibility.
- CGI output is limited to 128 MiB, CGI headers to 16 KiB, and CGI execution to 30 seconds.
- File responses can be streamed from a descriptor; generated responses and CGI output use memory buffers.
- This is an educational HTTP server, not a complete implementation of every HTTP RFC or a production deployment. Configuration must be chosen to avoid overlapping CGI and static-file access rules.

## Testing

Development testing covered HTTP functionality, CGI execution, concurrency, resource cleanup and error paths using `curl`, Python socket scripts, `/proc` monitoring and Valgrind. The following are results observed during development, not guarantees for all possible workloads.

| Test | Observed result |
| --- | --- |
| Sequential CGI GET and POST | 500 successful requests of each type |
| Concurrent CGI GET and POST | 500 successful requests of each type at concurrency 20 |
| CGI failures and malformed output | Expected 502 responses; resources released |
| Simultaneous CGI timeouts | 20 expected 504 responses; children reaped |
| Large CGI request and response bodies | 5 MiB input and 8 MiB output handled correctly |
| CGI output above limit | 502; server recovered |
| Static files, uploads, downloads, deletion and error pages | Expected status codes; FD counts returned to baseline |
| Interrupted transfers | Resources released; incomplete upload not created |
| FD exhaustion | Server survived a 64-FD limit and recovered; CGI pipe allocation failures returned 500 |
| Session stress | 4,000 successful independent session requests; expired entries removed and memory stabilized |
| Valgrind (main server process) | 0 definitely, indirectly or possibly lost bytes; 0 reported memory errors |

The Valgrind run was stopped with Ctrl+C; it reported 84,256 bytes still reachable and a listening socket open at exit, rather than lost heap allocations or leaked request resources. The resource monitoring tests showed no persistent FD or pipe leaks or zombie processes in the tested workloads.

For reproduction of the mandatory Siege availability check, create an empty page in the main website root and run:

```bash
# While Webserv is running
siege -b -c 20 -t 1M http://127.0.0.1:8080/siege_empty.html
```

The evaluation target is availability above 99.5%, stable memory usage, no hanging connections and continued operation without restarting. The exact availability should be measured on the final build.

For memory and descriptor checks:

```bash
valgrind --leak-check=full --show-leak-kinds=all \
    --track-origins=yes --track-fds=yes --trace-children=no \
    ./webserv default.conf
```

Run HTTP and CGI requests from another terminal, then inspect the Valgrind report. The 42 tester can also be run against the dedicated test website after setting the correct executable permissions and interpreter path:

```bash
./www/tester http://127.0.0.1:8090
```

## Resources

### References

- 42 Webserv subject, version 24.0 — project requirements, configuration and evaluation scope.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html)
- [RFC 9112 — HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html)
- [RFC 3875 — Common Gateway Interface (CGI/1.1)](https://www.rfc-editor.org/rfc/rfc3875.html)
- [RFC 6265 — HTTP State Management Mechanism](https://www.rfc-editor.org/rfc/rfc6265.html)
- [IANA HTTP Status Code Registry](https://www.iana.org/assignments/http-status-codes/)
- [Linux manual pages — poll(2)](https://man7.org/linux/man-pages/man2/poll.2.html), [socket(2)](https://man7.org/linux/man-pages/man2/socket.2.html), [fcntl(2)](https://man7.org/linux/man-pages/man2/fcntl.2.html), [execve(2)](https://man7.org/linux/man-pages/man2/execve.2.html), [waitpid(2)](https://man7.org/linux/man-pages/man2/waitpid.2.html)
- [NGINX HTTP core module documentation](https://nginx.org/en/docs/http/ngx_http_core_module.html) — reference for configuration concepts.
- [Valgrind user manual](https://valgrind.org/docs/manual/manual.html) and [curl documentation](https://curl.se/docs/).

### Use of AI

ChatGPT was used as a development and learning aid, particularly for:

- Understanding HTTP semantics, routing, filesystem handling, CGI communication and session lifecycles.
- Planning the resource-handling flow and discussing integration between the server event loop, HTTP parser and response builder.
- Reviewing source code, suggesting code changes and snippets, identifying edge cases and reasoning about error handling, memory management and descriptor ownership.
- Preparing `curl` and Python tests, stress and resource-leak testing procedures, interpreting Valgrind and `/proc` results, and preparing evaluation checklists.
- Drafting this README and organizing technical documentation.

AI suggestions were reviewed against the project requirements and tested where applicable. The team remains responsible for understanding, verifying and explaining the submitted implementation.
