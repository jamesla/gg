success:
```
$ gg plan

>> updating specs
   [+] specs/cli/plan/plan.md 1.9 <planned>
   [~] specs/cli/state/ls/ls.md 1.2 <planned>
   [-] specs/cli/test/test.md 1.4 <removed>
<< 1 added, 1 modified, 1 removed, 0 rejected, <n> unchanged

>> plan: success
```

error:
```
$ gg plan

>> updating specs
   [!] specs/cli/plan/plan.md 1.9 <rejected>: <reason>
   [~] specs/cli/state/ls/ls.md 1.2 <planned>
<< 0 added, 1 modified, 0 removed, 1 rejected, <n> unchanged

>> plan: error
```
