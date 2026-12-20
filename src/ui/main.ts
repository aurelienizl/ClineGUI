import { mount } from 'svelte'
import './styles/base.css'
import './styles/workspace.css'
import './styles/chat.css'
import './styles/dialogs.css'
import App from './App.svelte'
mount(App, { target: document.getElementById('app')! })
