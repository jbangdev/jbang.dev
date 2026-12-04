---
title: Code signing policy
tagline: How JBang's Windows binaries are signed
link: /code-signing-policy/
layout: splash
---

## Code signing policy

Free code signing provided by <a href="https://signpath.io">SignPath.io</a>, certificate by <a href="https://signpath.org">SignPath Foundation</a>.

This policy covers the Windows binaries published by the JBang project:

- the native executable `jbang.bin.exe` in the Windows distribution of [JBang](https://github.com/jbangdev/jbang)
- the MSI installer of [JBang Launch](https://github.com/jbangdev/jbang-launch)

Both are built from the source in those repositories by GitHub Actions on GitHub-hosted runners. Every release is approved by hand before it is signed.

### Team roles

- Committers and reviewers: the [jbang team](https://github.com/orgs/jbangdev/teams/jbang). Changes from anyone else come in as pull requests and are reviewed by a committer.
- Approvers: the [jbangdev owners](https://github.com/orgs/jbangdev/people?query=role%3Aowner)

<h2 id="privacy-policy">Privacy policy</h2>

JBang and JBang Launch have no accounts, no advertising and no analytics library. They use the network as described here.

### Version check and usage statistics

At most once a day, JBang fetches `version.txt` from `https://www.jbang.dev` in the background to see if a newer version is available. This happens without you asking for it.

- **What is sent:** an ordinary web request. Its user-agent contains the JBang version, the Java version and the operating system name and version. It contains nothing that identifies you, your scripts or your files.
- **What the server sees:** like any web request, it reaches the jbang.dev web server and its content delivery network from your IP address.
- **What it is used for:** the requests are counted, together with the user-agent details above and the approximate location the content delivery network derives from the IP address, to produce aggregate statistics about how much JBang is used. They are published at [jbang.dev/usage](/usage/).
- **How to turn it off:** set the `JBANG_NO_VERSION_CHECK` environment variable, or run JBang with `--offline`. See [Version Check](https://www.jbang.dev/documentation/jbang/latest/installation.html#version-check) in the documentation.

### Downloads you ask for

When you run a command, JBang downloads what that command needs: the script or application you named, its dependencies from the Maven repositories it uses, and a JDK if no suitable one is installed. These requests go to the servers that host them, such as Maven Central or GitHub.

### JBang Launch

JBang Launch makes no network requests itself. It only acts on a `jbang://` link that you open: it shows the command the link stands for and, after you confirm, runs it with JBang in a terminal.

### Scripts and applications

What a script or application that you run with JBang sends or downloads is up to that script or application.
